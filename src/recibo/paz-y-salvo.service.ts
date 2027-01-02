import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AlcancePazYSalvo,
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
import { acuerdoVigente } from '../common/acuerdo-cuenta.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { saldoAnteriorDe } from '../common/saldo-anterior.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { diaDeHecho } from '../hecho/hecho.tipos';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import {
  otrosCobrosDe,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import { sumar } from '../common/sumar';
import { pagosDePruebaDe } from '../pagos-en-linea/de-prueba';
import { PrismaService } from '../prisma/prisma.service';
import { ColaPorClave } from './cola-por-clave';
import type {
  DiceElArrendadorDto,
  EmitirPazYSalvoDto,
  GruposPazYSalvoDto,
  VistaPreviaPazYSalvoDto,
} from './completo/completo.dto';
import { construirPdfCompleto } from './completo/completo-pdf';
import { leerCompleto } from './completo/leer-completo';
import { PazYSalvoRespuestaDto } from './dto/paz-y-salvo-respuesta.dto';
import { emitirNumerado } from './emision-numerada';
import { construirPdfPazYSalvo } from './paz-y-salvo-pdf';
import {
  evaluarProcedencia,
  type ProcedenciaPazYSalvo,
} from './procedencia-paz-y-salvo';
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
  ACUERDO_VIGENTE:
    'Hay un acuerdo de pago vigente: todavía faltan cuotas por pagar.',
  OTROS_COBROS_PENDIENTES: 'Falta pagar la parte de un arreglo que se aceptó.',
  PARTES_SIN_DAR:
    'Falta dar o confirmar la parte de algún recibo de servicios.',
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
  insertarFila(
    datos: Prisma.DocumentoEmitidoUncheckedCreateInput,
    conPagosDePrueba = false,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Mientras se armaba el PDF pudo cambiar un pago (anularse, o abrirse un desacuerdo): se comprueba otra vez con
      // el contrato bloqueado.
      await bloquearContrato(tx, datos.contrato_id);
      const completo = datos.alcance === AlcancePazYSalvo.COMPLETO;
      const { grupos } = await this.exigirProcedencia(
        tx,
        datos.contrato_id,
        hoyEnBogota(),
        completo,
      );
      const dePrueba = await pagosDePruebaDe(tx, datos.contrato_id, new Date());
      // El PDF ya está hecho: si lo que dice cambió mientras tanto, no se guarda.
      if (
        dePrueba.length > 0 !== conPagosDePrueba ||
        (completo &&
          !dicenLoMismo(
            grupos,
            datos.contenido as unknown as GruposPazYSalvoDto,
          ))
      ) {
        throw new ConflictException({
          codigo: 'PAZ_Y_SALVO_CAMBIO',
          mensaje:
            'Algo cambió mientras se hacía. Revísalo e intenta otra vez.',
        });
      }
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
            ...(completo && { alcance: AlcancePazYSalvo.COMPLETO }),
          },
        });
      }
      return creadas;
    });
  }

  private async evaluar(
    cliente: Prisma.TransactionClient,
    contratoId: string,
    hoy: Date,
    completo: boolean,
  ): Promise<{
    procedencia: ProcedenciaPazYSalvo;
    grupos: GruposPazYSalvoDto | null;
  }> {
    const contrato = await cliente.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: {
        ...SELECT_PARA_CUENTA,
        ...SELECT_OTROS_COBROS,
        saldo_anterior_centavos: true,
        _count: { select: { desacuerdos: { where: { resuelto_en: null } } } },
      },
    });
    const cobrosPendientes = otrosCobrosDe(contrato)
      .map((c) => c.pendiente)
      .filter((pendiente) => pendiente > 0);
    // El de cánones no mira los servicios: sigue igual.
    const servicios = completo
      ? await leerCompleto(cliente, contratoId, hoy)
      : null;
    return {
      procedencia: evaluarProcedencia({
        estadoContrato: contrato.estado,
        periodos: periodosDeContrato(contrato, hoy),
        hoy,
        conAcuerdoVigente: acuerdoVigente(contrato.acuerdos_pago) !== null,
        pagoPorConfirmar: contrato.pagos.some(
          (p) => p.estado === EstadoPago.PENDIENTE,
        ),
        desacuerdoAbierto:
          contrato._count.desacuerdos + (servicios?.reclamosAbiertos ?? 0) > 0,
        saldoAnterior: saldoAnteriorDe(contrato),
        otrosCobros: {
          cantidad: cobrosPendientes.length,
          total_centavos: sumar(cobrosPendientes),
        },
        partesSinDar: servicios?.partes,
      }),
      grupos: servicios && { ...servicios.grupos, dice_arrendador: null },
    };
  }

  /** 409 PAZ_Y_SALVO_NO_PROCEDE con el motivo en `detalles` si el contrato no está a paz y salvo. */
  private async exigirProcedencia(
    cliente: Prisma.TransactionClient,
    contratoId: string,
    hoy: Date,
    completo = false,
  ) {
    const evaluacion = await this.evaluar(cliente, contratoId, hoy, completo);
    const { procedencia } = evaluacion;
    if (!procedencia.procede) {
      const { procede, ...detalles } = procedencia;
      void procede;
      throw new ConflictException({
        codigo: 'PAZ_Y_SALVO_NO_PROCEDE',
        mensaje: MENSAJE_NO_PROCEDE[procedencia.motivo],
        detalles,
      });
    }
    return evaluacion;
  }

  /** Qué diría el completo si se emitiera ahora. No guarda nada. */
  async vistaPrevia(
    contratoId: string,
    arrendadorId: string,
  ): Promise<VistaPreviaPazYSalvoDto> {
    await this.existeContratoDelArrendador(contratoId, arrendadorId);
    const { procedencia, grupos } = await this.evaluar(
      this.prisma,
      contratoId,
      hoyEnBogota(),
      true,
    );
    const devolucion = await this.prisma.actaEntrega.findFirst({
      where: {
        contrato_id: contratoId,
        momento: 'DEVOLUCION',
        estado: { not: 'EN_ARMADO' },
      },
      orderBy: { version: 'desc' },
      select: { juegos_de_llaves: true },
    });
    return {
      procede: procedencia.procede,
      motivo: procedencia.procede ? null : procedencia.motivo,
      mensaje: procedencia.procede
        ? null
        : MENSAJE_NO_PROCEDE[procedencia.motivo],
      grupos: grupos!,
      juegos_de_llaves_propuestos: devolucion?.juegos_de_llaves ?? null,
    };
  }

  /** El completo solo es el mismo si además dice lo mismo: lo que escribe quien arrienda no se pierde. */
  private async vigenteDelDia(
    contratoId: string,
    fechaCorte: Date,
    contenido: GruposPazYSalvoDto | null = null,
  ): Promise<DocumentoEmitido | null> {
    const deHoy = await this.prisma.documentoEmitido.findMany({
      where: {
        contrato_id: contratoId,
        tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
        fecha_corte: fechaCorte,
        anulado_en: null,
        alcance: contenido ? AlcancePazYSalvo.COMPLETO : null,
      },
      orderBy: { numero: 'asc' },
    });
    if (!contenido) return deHoy[0] ?? null;
    return (
      deHoy.find((d) => {
        const guardado = d.contenido as unknown as GruposPazYSalvoDto;
        return (
          dicenLoMismo(guardado, contenido) &&
          mismoTexto(guardado.dice_arrendador, contenido.dice_arrendador)
        );
      }) ?? null
    );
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
      anulado_en: documento.anulado_en,
      anulacion: await this.prisma.anulacionPazYSalvo.findFirst({
        where: { documento_id: documento.id },
        orderBy: { pedida_en: 'desc' },
        select: {
          estado: true,
          motivo: true,
          mensaje: true,
          pedida_en: true,
          cerrada_en: true,
        },
      }),
      alcance: documento.alcance ?? AlcancePazYSalvo.CANONES,
      grupos: documento.contenido as unknown as GruposPazYSalvoDto | null,
      con_pagos_de_prueba: await this.conPagosDePrueba(documento),
    };
  }

  /** Algo de lo que dio por pagado era de prueba. No se guarda: sale de los pagos que contaban cuando se emitió. */
  private async conPagosDePrueba({
    contrato_id,
    emitido_en,
  }: Pick<DocumentoEmitido, 'contrato_id' | 'emitido_en'>): Promise<boolean> {
    return (
      (await pagosDePruebaDe(this.prisma, contrato_id, emitido_en)).length > 0
    );
  }

  /**
   * Emite (201) o devuelve el ya emitido hoy para ese contrato (200, sin consumir número). Contrato
   * ajeno o inexistente: 404. Sin procedencia: 409 PAZ_Y_SALVO_NO_PROCEDE con el motivo en `detalles`.
   */
  async emitir(
    contratoId: string,
    arrendadorId: string,
    pedido: EmitirPazYSalvoDto = {},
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
    const completo = pedido.alcance === AlcancePazYSalvo.COMPLETO;
    let contenido: GruposPazYSalvoDto | null = null;
    if (completo) {
      const { grupos } = await this.exigirProcedencia(
        this.prisma,
        contrato.id,
        hoy,
        true,
      );
      contenido = {
        ...grupos!,
        dice_arrendador: {
          estado_del_lugar: pedido.estado_del_lugar!,
          llaves_devueltas: pedido.llaves_devueltas!,
          // Si no lo dijo no se guarda nada: el contenido es el mismo de siempre.
          ...(pedido.juegos_de_llaves
            ? { juegos_de_llaves: pedido.juegos_de_llaves }
            : {}),
        },
      };
    }
    const yaEmitido = await this.vigenteDelDia(contrato.id, hoy, contenido);
    if (yaEmitido) {
      return { documento: await this.aRespuesta(yaEmitido), creado: false };
    }

    if (!completo) await this.exigirProcedencia(this.prisma, contrato.id, hoy);

    let conPagosDePrueba = false;
    const { documento, creado } = await this.cola.ejecutar(arrendadorId, () =>
      emitirNumerado({
        prisma: this.prisma,
        almacenamiento: this.almacenamiento,
        logger: this.logger,
        arrendadorId,
        contratoId: contrato.id,
        tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
        vinculo: {
          fecha_corte: hoy,
          ...(contenido && {
            alcance: AlcancePazYSalvo.COMPLETO,
            contenido: contenido as unknown as Prisma.InputJsonObject,
          }),
        },
        existente: () => this.vigenteDelDia(contrato.id, hoy, contenido),
        insertarFila: (datos) => this.insertarFila(datos, conPagosDePrueba),
        descripcion: `de paz y salvo al contrato ${contrato.id}`,
        construirPdf: async (contexto) => {
          conPagosDePrueba =
            (
              await pagosDePruebaDe(
                this.prisma,
                contrato.id,
                contexto.emitidoEn,
              )
            ).length > 0;
          const datos = {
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
            con_pagos_de_prueba: conPagosDePrueba,
          };
          return contenido
            ? construirPdfCompleto({ ...datos, grupos: contenido })
            : construirPdfPazYSalvo(datos);
        },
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
        contenido: true,
        contrato_id: true,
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
      grupos: documento.contenido as unknown as GruposPazYSalvoDto | null,
      con_pagos_de_prueba: await this.conPagosDePrueba(documento),
    };
  }
}

type DelServidor = Pick<GruposPazYSalvoDto, 'con_respaldo' | 'sin_comprobar'>;

/** Los renglones que arma el servidor. JSONB no conserva el orden de las claves: se comparan por su texto. */
function dicenLoMismo(a: DelServidor | null, b: DelServidor | null): boolean {
  const textos = (g: DelServidor | null) =>
    JSON.stringify(
      g && [g.con_respaldo, g.sin_comprobar].map((r) => r.map((x) => x.texto)),
    );
  return textos(a) === textos(b);
}

const mismoTexto = (
  a: DiceElArrendadorDto | null,
  b: DiceElArrendadorDto | null,
) =>
  a?.estado_del_lugar === b?.estado_del_lugar &&
  a?.llaves_devueltas === b?.llaves_devueltas &&
  a?.juegos_de_llaves === b?.juegos_de_llaves;
