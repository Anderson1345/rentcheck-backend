import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import {
  DocumentoEmitido,
  EstadoPago,
  Prisma,
  RolSolicitante,
  TipoDocumentoEmitido,
} from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { quienAnotoPagos } from '../ayudante/lo-anoto';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { firmarTolerante } from '../common/firma-tolerante';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { registrarHecho, SISTEMA } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import { ColaPorClave } from './cola-por-clave';
import {
  PagoConReciboDto,
  ReciboRespuestaDto,
} from './dto/recibo-respuesta.dto';
import { SELECT_EXTRAS_DE_CUENTA } from '../common/estado-cuenta.util';
import { sumar } from '../common/sumar';
import { emitirNumerado } from './emision-numerada';
import { construirPdfRecibo } from './recibo-pdf';
import {
  esCodigoVerificacionValido,
  etiquetaDocumento,
  normalizarCodigoVerificacion,
  urlVerificacion,
} from './recibo.util';
import { ResultadoVerificacion } from './verificacion-html';

const SELECT_PAGO_PARA_RECIBO = {
  id: true,
  estado: true,
  arrendador_id: true,
  contrato_id: true,
  monto_centavos: true,
  fecha_reportada: true,
  periodo: true,
  concepto: true,
  medio: true,
  registrado_por: true,
  entregado_por: true,
  recibido_por: true,
  es_de_prueba: true,
  arrendador: { select: { nombre: true } },
  contrato: {
    select: {
      ...SELECT_EXTRAS_DE_CUENTA,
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

/** Lo que el recibo dice del pago. */
const delPago = (
  pago: Prisma.PagoGetPayload<{ select: typeof SELECT_PAGO_PARA_RECIBO }>,
  loAnoto: string | null,
) => ({
  arrendador_nombre: pago.arrendador.nombre,
  inquilino_nombre: pago.contrato.inquilino_nombre,
  inmueble_direccion: pago.contrato.unidad.inmueble.direccion,
  unidad_nombre: pago.contrato.unidad.nombre,
  periodo: pago.periodo,
  concepto: pago.concepto,
  monto_centavos: pago.monto_centavos,
  fecha_reportada: pago.fecha_reportada,
  medio: pago.medio,
  anotado_por: pago.registrado_por,
  lo_anoto: loAnoto,
  entregado_por: pago.entregado_por,
  recibido_por: pago.recibido_por,
  es_de_prueba: pago.es_de_prueba,
  descuento_centavos:
    pago.concepto === 'CANON'
      ? sumar(
          pago.contrato.descuentos_canon
            .filter((d) => d.periodo.getTime() === pago.periodo.getTime())
            .map((d) => d.valor_centavos),
        )
      : 0,
});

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
  private readonly cola = new ColaPorClave();

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  /**
   * Punto único de escritura de la fila (y de su hecho, en la misma transacción y solo si la fila es nueva);
   * separado para poder probar el fallo y la carrera.
   */
  insertarFila(datos: Prisma.DocumentoEmitidoUncheckedCreateInput) {
    return this.prisma.$transaction(async (tx) => {
      // Mientras se armaba el PDF el pago pudo anularse: con el contrato bloqueado se comprueba otra vez.
      if (datos.pago_id) {
        await bloquearContrato(tx, datos.contrato_id);
        const pago = await tx.pago.findUniqueOrThrow({
          where: { id: datos.pago_id },
          select: { estado: true },
        });
        if (pago.estado !== EstadoPago.APROBADO) {
          throw errorPagoNoAprobado();
        }
      }
      const creadas = await tx.documentoEmitido.createMany({
        data: [datos],
        skipDuplicates: true,
      });
      if (creadas.count === 1) {
        await registrarHecho(tx, {
          tipo: 'RECIBO_EMITIDO',
          contrato_id: datos.contrato_id,
          documento_emitido_id: datos.id,
          pago_id: datos.pago_id ?? undefined,
          quien: SISTEMA,
          antes: null,
          despues: { numero: datos.numero },
        });
      }
      return creadas;
    });
  }

  /** «Lo anotó Paola», si fue alguien que le ayuda a quien arrienda (BK4 J3). */
  private async loAnoto(pago: { id: string; registrado_por: RolSolicitante }) {
    return (await quienAnotoPagos(this.prisma, [pago])).get(pago.id) ?? null;
  }

  private buscarPorPago(pagoId: string) {
    return this.prisma.documentoEmitido.findUnique({
      where: { pago_id: pagoId },
    });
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

    const loAnoto = await this.loAnoto(pago);
    const { documento } = await this.cola.ejecutar(pago.arrendador_id, () =>
      emitirNumerado({
        prisma: this.prisma,
        almacenamiento: this.almacenamiento,
        logger: this.logger,
        arrendadorId: pago.arrendador_id,
        contratoId: pago.contrato_id,
        tipo: TipoDocumentoEmitido.RECIBO,
        vinculo: { pago_id: pagoId },
        existente: () => this.buscarPorPago(pagoId),
        insertarFila: (datos) => this.insertarFila(datos),
        descripcion: `de recibo al pago ${pagoId}`,
        construirPdf: (contexto) =>
          construirPdfRecibo({
            ...delPago(pago, loAnoto),
            etiqueta: contexto.etiqueta,
            numero: contexto.numero,
            emitido_en: contexto.emitidoEn,
            url_verificacion: contexto.urlVerificacion,
          }),
      }),
    );
    return documento;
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
    es_de_prueba: boolean,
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
      es_de_prueba,
    };
  }

  /** Recibo de un pago del arrendador autenticado. Ajeno o inexistente: 404; no aprobado: 409. */
  async reciboDeArrendador(
    pagoId: string,
    arrendadorId: string,
  ): Promise<ReciboRespuestaDto> {
    const pago = await this.prisma.pago.findFirst({
      where: { id: pagoId, arrendador_id: arrendadorId },
      select: { id: true, estado: true, es_de_prueba: true },
    });
    if (!pago) {
      throw new NotFoundException(
        'Pago no encontrado o no pertenece al arrendador autenticado.',
      );
    }
    if (pago.estado !== EstadoPago.APROBADO) {
      throw errorPagoNoAprobado();
    }
    return this.aRespuesta(
      await this.emitirParaPago(pago.id),
      pago.es_de_prueba,
    );
  }

  /**
   * El recibo de un pago ANULADO, marcado (BK2 G1). Se arma al pedirlo y no se guarda: el original, su número y su
   * huella quedan como estaban. Si nunca hubo recibo no hay nada que mostrar.
   */
  async anuladoDeArrendador(
    pagoId: string,
    arrendadorId: string,
  ): Promise<StreamableFile> {
    return this.pdfAnulado({ id: pagoId, arrendador_id: arrendadorId });
  }

  async anuladoDelInquilino(
    inquilinoId: string,
    contratoId: string,
    pagoId: string,
  ): Promise<StreamableFile> {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    return this.pdfAnulado({ id: pagoId, contrato_id: contratoId });
  }

  private async pdfAnulado(
    where: Prisma.PagoWhereInput,
  ): Promise<StreamableFile> {
    const pago = await this.prisma.pago.findFirst({
      where,
      select: { ...SELECT_PAGO_PARA_RECIBO, documento_emitido: true },
    });
    const original = pago?.documento_emitido;
    if (!pago || !original) {
      throw new NotFoundException('Ese pago no existe o nunca tuvo recibo.');
    }
    if (pago.estado !== EstadoPago.ANULADO || !original.anulado_en) {
      throw new ConflictException({
        codigo: 'PAGO_NO_ANULADO',
        mensaje: 'Ese pago no está anulado: pide su recibo de siempre.',
      });
    }
    const etiqueta = etiquetaDocumento(original.tipo, original.numero);
    const pdf = await construirPdfRecibo({
      ...delPago(pago, await this.loAnoto(pago)),
      etiqueta,
      numero: original.numero,
      emitido_en: original.emitido_en,
      url_verificacion: urlVerificacion(original.codigo_verificacion),
      anulado: {
        en: original.anulado_en,
        codigo: original.codigo_verificacion,
      },
    });
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="${etiqueta}-ANULADO.pdf"`,
    });
  }

  /** Pagos APROBADOS de un contrato vinculado al inquilino, con su recibo si ya existe. */
  async recibosDelInquilino(
    inquilinoId: string,
    contratoId: string,
  ): Promise<PagoConReciboDto[]> {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    return this.recibosDeContrato(contratoId);
  }

  /** Lo mismo para el arrendador del contrato. Ajeno o inexistente: 404. */
  async recibosDelArrendador(
    arrendadorId: string,
    contratoId: string,
  ): Promise<PagoConReciboDto[]> {
    await exigirContratoDelArrendador(this.prisma, arrendadorId, contratoId);
    return this.recibosDeContrato(contratoId);
  }

  /** Solo lee: listar nunca emite un recibo. Quien llama ya comprobó de quién es el contrato. */
  private async recibosDeContrato(
    contratoId: string,
  ): Promise<PagoConReciboDto[]> {
    const pagos = await this.prisma.pago.findMany({
      where: { contrato_id: contratoId, estado: EstadoPago.APROBADO },
      orderBy: [{ periodo: 'desc' }, { creado_en: 'desc' }],
      select: {
        id: true,
        periodo: true,
        concepto: true,
        monto_centavos: true,
        es_de_prueba: true,
        documento_emitido: {
          select: {
            tipo: true,
            numero: true,
            emitido_en: true,
            ruta: true,
            hash_sha256: true,
            codigo_verificacion: true,
          },
        },
      },
    });
    return Promise.all(
      pagos.map(async (pago) => ({
        pago_id: pago.id,
        periodo: pago.periodo,
        concepto: pago.concepto,
        monto_centavos: pago.monto_centavos,
        es_de_prueba: pago.es_de_prueba,
        recibo: pago.documento_emitido
          ? await this.aRespuesta(pago.documento_emitido, pago.es_de_prueba)
          : null,
      })),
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
      select: { id: true, estado: true, es_de_prueba: true },
    });
    if (!pago) {
      throw new NotFoundException('Pago no encontrado.');
    }
    if (pago.estado !== EstadoPago.APROBADO) {
      throw errorPagoNoAprobado();
    }
    return this.aRespuesta(
      await this.emitirParaPago(pago.id),
      pago.es_de_prueba,
    );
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
            concepto: true,
            monto_centavos: true,
            es_de_prueba: true,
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
      concepto: documento.pago.concepto,
      hash_sha256: documento.hash_sha256,
      es_de_prueba: documento.pago.es_de_prueba,
    };
  }
}
