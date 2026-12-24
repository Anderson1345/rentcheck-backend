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
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import {
  periodosDeContrato,
  SELECT_PARA_CUENTA,
} from '../common/deuda-contrato.util';
import { firmarTolerante } from '../common/firma-tolerante';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { saldoAnteriorDe } from '../common/saldo-anterior.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { diaDeHecho } from '../hecho/hecho.tipos';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import { ColaPorClave } from './cola-por-clave';
import { PazYSalvoRespuestaDto } from './dto/paz-y-salvo-respuesta.dto';
import { emitirNumerado } from './emision-numerada';
import { construirPdfPazYSalvo } from './paz-y-salvo-pdf';
import { evaluarProcedencia } from './procedencia-paz-y-salvo';
import {
  esCodigoVerificacionValido,
  etiquetaDocumento,
  normalizarCodigoVerificacion,
  urlVerificacion,
} from './recibo.util';
import { ResultadoVerificacionPazYSalvo } from './verificacion-html';

const MENSAJE_NO_PROCEDE = {
  ESTADO_CONTRATO:
    'El paz y salvo solo se emite para contratos activos, vencidos o terminados anticipadamente.',
  DEUDA_VENCIDA: 'El contrato tiene cánones vencidos sin pagar.',
  PAGO_EN_REVISION:
    'Hay un pago en revisión: apruébalo o recházalo antes de emitir el paz y salvo.',
  DESACUERDO_ABIERTO:
    'Hay un desacuerdo abierto: ciérrenlo antes de emitir el paz y salvo.',
  SALDO_ANTERIOR_PENDIENTE: 'Todavía queda saldo de antes por pagar.',
} as const;

/**
 * Paz y salvo de cánones (N1-B2): lo emite el arrendador del contrato, con corte en el día de hoy en
 * Bogotá (calculado en el servidor, sin parámetro de fecha), y solo si el contrato no tiene deuda ni pagos
 * en revisión (`evaluarProcedencia`, que reutiliza `periodosDeContrato` y `resumirDeuda`). Mismo patrón que
 * el recibo: cola por arrendador, número consecutivo propio de la serie PAZ_Y_SALVO con reintento ante la
 * unicidad, archivo subido sin sobrescribir fuera de transacciones, huella del buffer y código aleatorio.
 * Idempotente: el mismo contrato con la misma fecha de corte devuelve el documento ya emitido.
 */
@Injectable()
export class PazYSalvoService {
  private readonly logger = new Logger(PazYSalvoService.name);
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
      // Mientras se armaba el PDF pudo cambiar un pago (anularse, o abrirse un desacuerdo): se comprueba otra vez con
      // el contrato bloqueado.
      await bloquearContrato(tx, datos.contrato_id);
      await this.exigirProcedencia(tx, datos.contrato_id, hoyEnBogota());
      const creadas = await tx.documentoEmitido.createMany({
        data: [datos],
        skipDuplicates: true,
      });
      if (creadas.count === 1) {
        await registrarHecho(tx, {
          tipo: 'PAZ_Y_SALVO_EMITIDO',
          contrato_id: datos.contrato_id,
          documento_emitido_id: datos.id,
          quien: elArrendador(datos.arrendador_id),
          antes: null,
          despues: {
            numero: datos.numero,
            fecha_corte:
              datos.fecha_corte instanceof Date
                ? diaDeHecho(datos.fecha_corte)
                : null,
          },
        });
      }
      return creadas;
    });
  }

  /** 409 PAZ_Y_SALVO_NO_PROCEDE con el motivo en `detalles` si el contrato no está a paz y salvo. */
  private async exigirProcedencia(
    cliente: Prisma.TransactionClient,
    contratoId: string,
    hoy: Date,
  ): Promise<void> {
    const contrato = await cliente.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: {
        ...SELECT_PARA_CUENTA,
        saldo_anterior_centavos: true,
        _count: { select: { desacuerdos: { where: { resuelto_en: null } } } },
      },
    });
    const procedencia = evaluarProcedencia({
      estadoContrato: contrato.estado,
      periodos: periodosDeContrato(contrato, hoy),
      hoy,
      pagoPorConfirmar: contrato.pagos.some(
        (p) => p.estado === EstadoPago.PENDIENTE,
      ),
      desacuerdoAbierto: contrato._count.desacuerdos > 0,
      saldoAnterior: saldoAnteriorDe(contrato),
    });
    if (procedencia.procede) {
      return;
    }
    const detalles =
      procedencia.motivo === 'DEUDA_VENCIDA'
        ? {
            motivo: procedencia.motivo,
            cantidad: procedencia.cantidad,
            total_pendiente_centavos: procedencia.total_pendiente_centavos,
          }
        : { motivo: procedencia.motivo };
    throw new ConflictException({
      codigo: 'PAZ_Y_SALVO_NO_PROCEDE',
      mensaje: MENSAJE_NO_PROCEDE[procedencia.motivo],
      detalles,
    });
  }

  private vigenteDelDia(contratoId: string, fechaCorte: Date) {
    return this.prisma.documentoEmitido.findFirst({
      where: {
        contrato_id: contratoId,
        tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
        fecha_corte: fechaCorte,
        anulado_en: null,
      },
      orderBy: { numero: 'asc' },
    });
  }

  private async aRespuesta(
    documento: DocumentoEmitido,
  ): Promise<PazYSalvoRespuestaDto> {
    const etiqueta = etiquetaDocumento(documento.tipo, documento.numero);
    return {
      id: documento.id,
      numero: documento.numero,
      etiqueta,
      // Un paz y salvo siempre nace con fecha de corte; el campo es opcional solo en el esquema general.
      fecha_corte: documento.fecha_corte ?? documento.emitido_en,
      emitido_en: documento.emitido_en,
      codigo_verificacion: documento.codigo_verificacion,
      url_firmada: await firmarTolerante(
        this.almacenamiento,
        documento.ruta,
        this.logger,
        `paz y salvo ${etiqueta}`,
      ),
      hash_sha256: documento.hash_sha256,
      url_verificacion: urlVerificacion(
        documento.codigo_verificacion,
        documento.tipo,
      ),
      anulado: documento.anulado_en !== null,
    };
  }

  /**
   * Emite (201) o devuelve el ya emitido hoy para ese contrato (200, sin consumir número). Contrato
   * ajeno o inexistente: 404. Sin procedencia: 409 PAZ_Y_SALVO_NO_PROCEDE con el motivo en `detalles`.
   */
  async emitir(
    contratoId: string,
    arrendadorId: string,
  ): Promise<{ documento: PazYSalvoRespuestaDto; creado: boolean }> {
    const contrato = await this.prisma.contrato.findFirst({
      where: { id: contratoId, arrendador_id: arrendadorId },
      select: {
        id: true,
        inquilino_nombre: true,
        arrendador: { select: { nombre: true } },
        unidad: {
          select: { nombre: true, inmueble: { select: { direccion: true } } },
        },
      },
    });
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }

    const hoy = hoyEnBogota();
    const yaEmitido = await this.vigenteDelDia(contrato.id, hoy);
    if (yaEmitido) {
      return { documento: await this.aRespuesta(yaEmitido), creado: false };
    }

    await this.exigirProcedencia(this.prisma, contrato.id, hoy);

    const { documento, creado } = await this.cola.ejecutar(arrendadorId, () =>
      emitirNumerado({
        prisma: this.prisma,
        almacenamiento: this.almacenamiento,
        logger: this.logger,
        arrendadorId,
        contratoId: contrato.id,
        tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
        vinculo: { fecha_corte: hoy },
        existente: () => this.vigenteDelDia(contrato.id, hoy),
        insertarFila: (datos) => this.insertarFila(datos),
        descripcion: `de paz y salvo al contrato ${contrato.id}`,
        construirPdf: (contexto) =>
          construirPdfPazYSalvo({
            etiqueta: contexto.etiqueta,
            numero: contexto.numero,
            emitido_en: contexto.emitidoEn,
            fecha_corte: hoy,
            arrendador_nombre: contrato.arrendador.nombre,
            inquilino_nombre: contrato.inquilino_nombre,
            inmueble_direccion: contrato.unidad.inmueble.direccion,
            unidad_nombre: contrato.unidad.nombre,
            codigo_verificacion: contexto.codigo,
            url_verificacion: contexto.urlVerificacion,
          }),
      }),
    );
    return { documento: await this.aRespuesta(documento), creado };
  }

  private async existeContratoDelArrendador(
    contratoId: string,
    arrendadorId: string,
  ): Promise<void> {
    const contrato = await this.prisma.contrato.findFirst({
      where: { id: contratoId, arrendador_id: arrendadorId },
      select: { id: true },
    });
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }
  }

  private listarDelContrato(contratoId: string) {
    return this.prisma.documentoEmitido.findMany({
      where: {
        contrato_id: contratoId,
        tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
      },
      orderBy: [{ emitido_en: 'desc' }, { numero: 'desc' }],
    });
  }

  private async unoDelContrato(contratoId: string, documentoId: string) {
    const documento = await this.prisma.documentoEmitido.findFirst({
      where: {
        id: documentoId,
        contrato_id: contratoId,
        tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
      },
    });
    if (!documento) {
      throw new NotFoundException('Paz y salvo no encontrado.');
    }
    return documento;
  }

  async listarDeArrendador(contratoId: string, arrendadorId: string) {
    await this.existeContratoDelArrendador(contratoId, arrendadorId);
    return Promise.all(
      (await this.listarDelContrato(contratoId)).map((d) => this.aRespuesta(d)),
    );
  }

  async obtenerDeArrendador(
    contratoId: string,
    documentoId: string,
    arrendadorId: string,
  ) {
    await this.existeContratoDelArrendador(contratoId, arrendadorId);
    return this.aRespuesta(await this.unoDelContrato(contratoId, documentoId));
  }

  async listarDeInquilino(inquilinoId: string, contratoId: string) {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    return Promise.all(
      (await this.listarDelContrato(contratoId)).map((d) => this.aRespuesta(d)),
    );
  }

  async obtenerDeInquilino(
    inquilinoId: string,
    contratoId: string,
    documentoId: string,
  ) {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    return this.aRespuesta(await this.unoDelContrato(contratoId, documentoId));
  }

  /**
   * Para la página pública: solo lo que no es personal. null si el código no tiene el formato, no existe
   * o es de otro tipo de documento (se ven igual).
   */
  async verificar(
    codigoCrudo: string,
  ): Promise<ResultadoVerificacionPazYSalvo | null> {
    const codigo = normalizarCodigoVerificacion(codigoCrudo);
    if (!esCodigoVerificacionValido(codigo)) {
      return null;
    }
    const documento = await this.prisma.documentoEmitido.findFirst({
      where: {
        codigo_verificacion: codigo,
        tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
      },
      select: {
        tipo: true,
        numero: true,
        hash_sha256: true,
        anulado_en: true,
        fecha_corte: true,
        emitido_en: true,
      },
    });
    if (!documento) {
      return null;
    }
    return {
      anulado: documento.anulado_en !== null,
      etiqueta: etiquetaDocumento(documento.tipo, documento.numero),
      fecha_corte: documento.fecha_corte ?? documento.emitido_en,
      hash_sha256: documento.hash_sha256,
    };
  }
}
