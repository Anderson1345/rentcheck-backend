import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DocumentoEmitido,
  EstadoPago,
  Prisma,
  TipoDocumentoEmitido,
} from '@prisma/client';
import { createHash } from 'crypto';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { firmarTolerante } from '../common/firma-tolerante';
import { PrismaService } from '../prisma/prisma.service';
import {
  PagoConReciboDto,
  ReciboRespuestaDto,
} from './dto/recibo-respuesta.dto';
import { construirPdfRecibo } from './recibo-pdf';
import {
  esCodigoVerificacionValido,
  etiquetaDocumento,
  generarCodigoVerificacion,
  normalizarCodigoVerificacion,
  rutaDeDocumento,
  urlVerificacion,
} from './recibo.util';
import { ResultadoVerificacion } from './verificacion-html';

/** Cuántas veces se reintenta el número si otra instancia lo toma primero. */
const INTENTOS_DE_NUMERO = 12;

const SELECT_PAGO_PARA_RECIBO = {
  id: true,
  estado: true,
  arrendador_id: true,
  contrato_id: true,
  monto_centavos: true,
  fecha_reportada: true,
  periodo: true,
  arrendador: { select: { nombre: true } },
  contrato: {
    select: {
      inquilino_nombre: true,
      unidad: {
        select: {
          nombre: true,
          inmueble: { select: { direccion: true } },
        },
      },
    },
  },
} as const;

function errorPagoNoAprobado() {
  return new ConflictException({
    codigo: 'PAGO_NO_APROBADO',
    mensaje: 'Solo los pagos aprobados tienen recibo.',
  });
}

/**
 * Recibos de pago (N1-B1): uno por pago APROBADO, con número consecutivo por arrendador, huella SHA-256 del
 * PDF subido y un código aleatorio para la página pública de verificación. Nunca se sobrescribe ni se borra
 * un recibo: el archivo se sube con upsert=false FUERA de toda transacción; si falla la fila se borra el
 * archivo huérfano, y si falla la subida no se consume número (el número solo existe al confirmar la fila).
 */
@Injectable()
export class ReciboService {
  private readonly logger = new Logger(ReciboService.name);
  /** Emisiones en curso por arrendador: en esta instancia se hacen de a una (la base decide el resto). */
  private readonly enCurso = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  /** Punto único de escritura de la fila; separado para poder probar el fallo y la carrera. */
  insertarFila(datos: Prisma.DocumentoEmitidoUncheckedCreateInput) {
    return this.prisma.documentoEmitido.createMany({
      data: [datos],
      skipDuplicates: true,
    });
  }

  private buscarPorPago(pagoId: string) {
    return this.prisma.documentoEmitido.findUnique({
      where: { pago_id: pagoId },
    });
  }

  private async eliminarArchivoHuerfano(ruta: string): Promise<void> {
    try {
      await this.almacenamiento.eliminarArchivo(ruta);
    } catch {
      this.logger.warn('No se pudo eliminar un archivo huérfano de recibo.');
    }
  }

  /** Ejecuta `tarea` después de las emisiones anteriores del mismo arrendador. */
  private enSerie<T>(
    arrendadorId: string,
    tarea: () => Promise<T>,
  ): Promise<T> {
    const anterior = this.enCurso.get(arrendadorId) ?? Promise.resolve();
    const actual = anterior.then(tarea, tarea);
    const cola = actual.then(
      () => undefined,
      () => undefined,
    );
    this.enCurso.set(arrendadorId, cola);
    void cola.then(() => {
      if (this.enCurso.get(arrendadorId) === cola) {
        this.enCurso.delete(arrendadorId);
      }
    });
    return actual;
  }

  /**
   * El recibo del pago, creándolo si falta (idempotente: el mismo pago siempre da la misma fila, con el
   * mismo número y la misma huella). 404 si el pago no existe; 409 PAGO_NO_APROBADO si no está aprobado.
   */
  async emitirParaPago(pagoId: string): Promise<DocumentoEmitido> {
    const existente = await this.buscarPorPago(pagoId);
    if (existente) {
      return existente;
    }
    const pago = await this.prisma.pago.findUnique({
      where: { id: pagoId },
      select: SELECT_PAGO_PARA_RECIBO,
    });
    if (!pago) {
      throw new NotFoundException('Pago no encontrado.');
    }
    if (pago.estado !== EstadoPago.APROBADO) {
      throw errorPagoNoAprobado();
    }

    return this.enSerie(pago.arrendador_id, async () => {
      let numeroMinimo = 1;
      for (let intento = 1; intento <= INTENTOS_DE_NUMERO; intento += 1) {
        const yaCreado = await this.buscarPorPago(pagoId);
        if (yaCreado) {
          return yaCreado;
        }
        const ultimo = await this.prisma.documentoEmitido.aggregate({
          where: {
            arrendador_id: pago.arrendador_id,
            tipo: TipoDocumentoEmitido.RECIBO,
          },
          _max: { numero: true },
        });
        const numero = Math.max((ultimo._max.numero ?? 0) + 1, numeroMinimo);
        const codigo = generarCodigoVerificacion();
        const emitidoEn = new Date();
        const etiqueta = etiquetaDocumento(TipoDocumentoEmitido.RECIBO, numero);

        const buffer = await construirPdfRecibo({
          etiqueta,
          numero,
          emitido_en: emitidoEn,
          arrendador_nombre: pago.arrendador.nombre,
          inquilino_nombre: pago.contrato.inquilino_nombre,
          inmueble_direccion: pago.contrato.unidad.inmueble.direccion,
          unidad_nombre: pago.contrato.unidad.nombre,
          periodo: pago.periodo,
          monto_centavos: pago.monto_centavos,
          fecha_reportada: pago.fecha_reportada,
          url_verificacion: urlVerificacion(codigo),
        });
        const hash = createHash('sha256').update(buffer).digest('hex');
        const ruta = rutaDeDocumento(
          pago.arrendador_id,
          TipoDocumentoEmitido.RECIBO,
          numero,
          hash,
        );

        // Si la subida falla, no hay fila y no se consumió ningún número.
        await this.almacenamiento.subirArchivo(
          buffer,
          ruta,
          'application/pdf',
          false,
        );

        let creadas: number;
        try {
          ({ count: creadas } = await this.insertarFila({
            arrendador_id: pago.arrendador_id,
            contrato_id: pago.contrato_id,
            tipo: TipoDocumentoEmitido.RECIBO,
            numero,
            codigo_verificacion: codigo,
            ruta,
            hash_sha256: hash,
            emitido_en: emitidoEn,
            pago_id: pagoId,
          }));
        } catch (error) {
          await this.eliminarArchivoHuerfano(ruta);
          throw error;
        }

        if (creadas === 1) {
          return this.prisma.documentoEmitido.findUniqueOrThrow({
            where: { pago_id: pagoId },
          });
        }

        // count = 0: o el pago ya tiene recibo (otra petición lo creó) o otra instancia tomó este número.
        await this.eliminarArchivoHuerfano(ruta);
        const creadoPorOtra = await this.buscarPorPago(pagoId);
        if (creadoPorOtra) {
          return creadoPorOtra;
        }
        numeroMinimo = numero + 1;
      }
      throw new Error(
        `No fue posible asignar un número de recibo al pago ${pagoId}.`,
      );
    });
  }

  /**
   * Emisión al aprobar un pago: la aprobación ya quedó firme, así que un fallo aquí no la deshace. El
   * recibo se crea después, al pedirlo. El registro no lleva datos personales.
   */
  async generarSinPropagarErrores(pagoId: string): Promise<void> {
    try {
      await this.emitirParaPago(pagoId);
    } catch (error) {
      this.logger.error(
        `No fue posible emitir el recibo del pago ${pagoId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async aRespuesta(
    documento: Pick<
      DocumentoEmitido,
      | 'tipo'
      | 'numero'
      | 'emitido_en'
      | 'ruta'
      | 'hash_sha256'
      | 'codigo_verificacion'
    >,
  ): Promise<ReciboRespuestaDto> {
    const etiqueta = etiquetaDocumento(documento.tipo, documento.numero);
    return {
      numero: documento.numero,
      etiqueta,
      emitido_en: documento.emitido_en,
      url_firmada: await firmarTolerante(
        this.almacenamiento,
        documento.ruta,
        this.logger,
        `recibo ${etiqueta}`,
      ),
      hash_sha256: documento.hash_sha256,
      url_verificacion: urlVerificacion(documento.codigo_verificacion),
    };
  }

  /** Recibo de un pago del arrendador autenticado. Ajeno o inexistente: 404; no aprobado: 409. */
  async reciboDeArrendador(
    pagoId: string,
    arrendadorId: string,
  ): Promise<ReciboRespuestaDto> {
    const pago = await this.prisma.pago.findFirst({
      where: { id: pagoId, arrendador_id: arrendadorId },
      select: { id: true, estado: true },
    });
    if (!pago) {
      throw new NotFoundException(
        'Pago no encontrado o no pertenece al arrendador autenticado.',
      );
    }
    if (pago.estado !== EstadoPago.APROBADO) {
      throw errorPagoNoAprobado();
    }
    return this.aRespuesta(await this.emitirParaPago(pago.id));
  }

  /** Pagos APROBADOS de un contrato vinculado al inquilino, con su recibo si ya existe. */
  async recibosDelInquilino(
    inquilinoId: string,
    contratoId: string,
  ): Promise<PagoConReciboDto[]> {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    const pagos = await this.prisma.pago.findMany({
      where: { contrato_id: contratoId, estado: EstadoPago.APROBADO },
      orderBy: [{ periodo: 'desc' }, { creado_en: 'desc' }],
      select: {
        id: true,
        periodo: true,
        monto_centavos: true,
        documento_emitido: {
          select: { tipo: true, numero: true, emitido_en: true, ruta: true },
        },
      },
    });
    return Promise.all(
      pagos.map(async (pago) => {
        const documento = pago.documento_emitido;
        const etiqueta = documento
          ? etiquetaDocumento(documento.tipo, documento.numero)
          : '';
        return {
          pago_id: pago.id,
          periodo: pago.periodo,
          monto_centavos: pago.monto_centavos,
          recibo: documento
            ? {
                numero: documento.numero,
                etiqueta,
                emitido_en: documento.emitido_en,
                url_firmada: await firmarTolerante(
                  this.almacenamiento,
                  documento.ruta,
                  this.logger,
                  `recibo ${etiqueta}`,
                ),
              }
            : null,
        };
      }),
    );
  }

  /** Recibo de un pago de un contrato del inquilino; lo crea si falta. Lo ajeno es 404. */
  async reciboDelInquilino(
    inquilinoId: string,
    contratoId: string,
    pagoId: string,
  ): Promise<ReciboRespuestaDto> {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    const pago = await this.prisma.pago.findFirst({
      where: { id: pagoId, contrato_id: contratoId },
      select: { id: true, estado: true },
    });
    if (!pago) {
      throw new NotFoundException('Pago no encontrado.');
    }
    if (pago.estado !== EstadoPago.APROBADO) {
      throw errorPagoNoAprobado();
    }
    return this.aRespuesta(await this.emitirParaPago(pago.id));
  }

  /**
   * Para la página pública: solo lo que no es personal. null si el código no tiene el formato o no
   * existe (los dos casos se ven igual).
   */
  async verificar(codigoCrudo: string): Promise<ResultadoVerificacion | null> {
    const codigo = normalizarCodigoVerificacion(codigoCrudo);
    if (!esCodigoVerificacionValido(codigo)) {
      return null;
    }
    const documento = await this.prisma.documentoEmitido.findFirst({
      where: {
        codigo_verificacion: codigo,
        tipo: TipoDocumentoEmitido.RECIBO,
      },
      select: {
        tipo: true,
        numero: true,
        hash_sha256: true,
        anulado_en: true,
        pago: {
          select: {
            fecha_reportada: true,
            periodo: true,
            monto_centavos: true,
          },
        },
      },
    });
    if (!documento?.pago) {
      return null;
    }
    return {
      anulado: documento.anulado_en !== null,
      etiqueta: etiquetaDocumento(documento.tipo, documento.numero),
      fecha_pago: documento.pago.fecha_reportada,
      monto_centavos: documento.pago.monto_centavos,
      periodo: documento.pago.periodo,
      hash_sha256: documento.hash_sha256,
    };
  }
}
