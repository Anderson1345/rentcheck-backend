import { Inject, Injectable } from '@nestjs/common';
import {
  EstadoIntentoPago,
  EstadoPago,
  type IntentoPagoEnLinea,
  MedioPago,
  MotivoAnulacionPago,
  MotivoPorAclarar,
  Prisma,
  ResultadoEventoPago,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { revisarAcuerdoDeCuota } from '../acuerdo/revisar-acuerdo';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
  vinculosDelPago,
} from '../alerta/crear-alerta';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { pagoEnHecho } from '../hecho/hecho.tipos';
import {
  type ClienteDeTransaccion,
  registrarHecho,
  SISTEMA,
} from '../hecho/registrar-hecho';
import {
  marcarAnulado,
  pazYSalvoQueLoCubre,
  terminarDeAnular,
} from '../pago/anular-pago';
import { reportePorRevisar } from '../pago/por-revisar';
import { PrismaService } from '../prisma/prisma.service';
import { ReciboService } from '../recibo/recibo.service';
import {
  CONFIGURACION_PAGO_EN_LINEA,
  type ConfiguracionPagoEnLinea,
} from './configuracion';
import {
  decidirAccionPorEvento,
  type EstadoPagoLocal,
} from './decision-evento';
import { intentoEnHecho, noPaso, SIN_TERMINAR } from './en-curso';
import type { EstadoWompi } from './estados-wompi';
import {
  periodoDelPago,
  porQueNoSePuede,
  SELECT_PARA_LO_QUE_FALTA,
} from './lo-que-falta';
import { leerReferenciaPago } from './referencia-pago';
import { textoAprobado, textoDevuelto, textoPorAclarar } from './textos';

/** Cómo terminó un pago, dicho por el proveedor o por la página de prueba. */
export interface Desenlace {
  referencia: string;
  valor_centavos: number;
  moneda: string;
  estado: EstadoWompi;
  transaccion_id: string | null;
  /** Solo la página de prueba: la huella del código, que se gasta aquí mismo. */
  codigo_hash?: string;
}

/** Uno vencido todavía puede aprobarse: la persona pudo pagar antes de la hora y el aviso llegar después. */
const PARA_DECIDIR: Record<EstadoIntentoPago, EstadoPagoLocal> = {
  CREADO: 'PENDIENTE',
  EN_PROCESO: 'PENDIENTE',
  VENCIDO: 'PENDIENTE',
  APROBADO: 'APROBADO',
  RECHAZADO: 'RECHAZADO',
};

const SELECT_CONTRATO = {
  ...SELECT_PARA_LO_QUE_FALTA,
  id: true,
  arrendador_id: true,
  inquilino_id: true,
  vinculado_en: true,
} as const satisfies Prisma.ContratoSelect;

/**
 * ÚNICO lugar donde un pago en línea de prueba cambia de estado por lo que dice el proveedor (BK4 J6). Lo llaman el aviso de
 * la pasarela, la consulta de la app, la tarea diaria y la página de prueba: los cuatro a la vez dejan un solo pago.
 */
@Injectable()
export class ResolverIntentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recibos: ReciboService,
    @Inject(CONFIGURACION_PAGO_EN_LINEA)
    private readonly config: ConfiguracionPagoEnLinea,
  ) {}

  async aplicar(desenlace: Desenlace): Promise<ResultadoEventoPago> {
    if (this.config.modo === 'desactivado') {
      return ResultadoEventoPago.SIN_EFECTO;
    }
    if (leerReferenciaPago(desenlace.referencia) === null) {
      return ResultadoEventoPago.NO_COINCIDE;
    }
    const previo = await this.prisma.intentoPagoEnLinea.findUnique({
      where: { referencia: desenlace.referencia },
      select: { id: true, contrato_id: true, proveedor: true },
    });
    if (!previo || previo.proveedor !== this.config.proveedor) {
      return ResultadoEventoPago.NO_COINCIDE;
    }
    const { resultado, pago_id } = await this.prisma.$transaction(
      async (tx) => {
        // Primero el contrato, como todo lo que cambia su cuenta.
        await bloquearContrato(tx, previo.contrato_id);
        const intento = await tx.intentoPagoEnLinea.findUniqueOrThrow({
          where: { id: previo.id },
        });
        return this.decidir(tx, intento, desenlace);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    // El pago ya quedó firme. Si el recibo falla, se hace al pedirlo.
    if (pago_id) await this.recibos.generarSinPropagarErrores(pago_id);
    return resultado;
  }

  private async decidir(
    tx: ClienteDeTransaccion,
    intento: IntentoPagoEnLinea,
    d: Desenlace,
  ): Promise<{ resultado: ResultadoEventoPago; pago_id?: string }> {
    if (d.moneda !== 'COP' || d.valor_centavos !== intento.valor_centavos) {
      return { resultado: ResultadoEventoPago.NO_COINCIDE };
    }
    const sinTerminar = SIN_TERMINAR.includes(intento.estado);
    if (d.codigo_hash !== undefined) {
      const sirve =
        sinTerminar &&
        intento.codigo_hash === d.codigo_hash &&
        intento.vence_en > new Date();
      if (!sirve) return { resultado: ResultadoEventoPago.SIN_EFECTO };
    }
    const si = (aplico: boolean) => ({
      resultado: aplico
        ? ResultadoEventoPago.APLICADO
        : ResultadoEventoPago.SIN_EFECTO,
    });
    if (d.estado === 'PENDING') {
      const { count } = await tx.intentoPagoEnLinea.updateMany({
        where: { id: intento.id, estado: EstadoIntentoPago.CREADO },
        data: {
          estado: EstadoIntentoPago.EN_PROCESO,
          transaccion_id: d.transaccion_id,
        },
      });
      return si(count === 1);
    }
    const { accion, motivo } = decidirAccionPorEvento({
      pago: {
        id: intento.id,
        estado: PARA_DECIDIR[intento.estado],
        montoCentavos: intento.valor_centavos,
      },
      datosEvento: {
        evento: 'transaction.updated',
        transaccionId: d.transaccion_id ?? intento.id,
        referencia: d.referencia,
        montoCentavos: d.valor_centavos,
        moneda: 'COP',
        estado: d.estado,
      },
    });
    switch (accion) {
      case 'IGNORAR':
        return si(false);
      case 'RECHAZAR_INTENTO':
        return si(
          sinTerminar &&
            (await noPaso(tx, intento, 'RECHAZADO', {
              transaccion_id: d.transaccion_id,
            })),
        );
      case 'CONFIRMAR_PAGO':
        return this.aprobar(tx, intento, d);
      case 'REVISION_MANUAL':
        if (motivo === 'ANULACION_DE_PAGO_APROBADO') {
          return this.devolver(tx, intento, d);
        }
        // Se había dicho que no pasó y ahora dicen que sí: no se aplica solo, pero tampoco se pierde.
        return motivo === 'ESTADO_PAGO_NO_PERMITE'
          ? this.aprobar(tx, intento, d, MotivoPorAclarar.OTRO)
          : { resultado: ResultadoEventoPago.NO_COINCIDE };
    }
  }

  /**
   * ¿Quien arrienda lo tiene encendido y su cuenta sigue abierta? Bloquea su fila: apagarlo o cerrar la cuenta espera a que
   * esto termine, o esto ya lo ve apagado.
   */
  private async encendido(
    tx: ClienteDeTransaccion,
    arrendadorId: string,
  ): Promise<boolean> {
    const [fila] = await tx.$queryRaw<{ encendido: boolean }[]>`
      SELECT (acepta_pago_en_linea AND baja_en IS NULL) AS encendido
      FROM "Arrendador" WHERE id = ${arrendadorId}::uuid FOR SHARE`;
    return fila?.encendido === true;
  }

  private async aprobar(
    tx: ClienteDeTransaccion,
    intento: IntentoPagoEnLinea,
    d: Desenlace,
    yaSeSabe?: MotivoPorAclarar,
  ): Promise<{ resultado: ResultadoEventoPago; pago_id?: string }> {
    const contrato = await tx.contrato.findUniqueOrThrow({
      where: { id: intento.contrato_id },
      select: SELECT_CONTRATO,
    });
    // Apagado a mitad de camino: no se aprueba nada. Sigue sin terminar hasta su hora; encenderlo otra vez lo retoma.
    if (!(await this.encendido(tx, contrato.arrendador_id))) {
      return { resultado: ResultadoEventoPago.SIN_EFECTO };
    }
    const hoy = hoyEnBogota();
    const periodo = periodoDelPago(contrato, intento);
    const { concepto, cobro_arreglo_id, cuota_id, contrato_id } = intento;
    const quePaga = { concepto, periodo, cobro_arreglo_id, cuota_id };
    const motivo =
      yaSeSabe ??
      (intento.cancelado_en ||
      !(await this.sigueSiendoSuyo(tx, contrato, intento)) ||
      (await reportePorRevisar(tx, { contrato_id, ...quePaga }))
        ? MotivoPorAclarar.OTRO
        : await porQueNoSePuede(tx, contrato, intento, hoy));
    const aprobado = {
      estado: EstadoIntentoPago.APROBADO,
      resuelto_en: new Date(),
      cancelado_en: null,
      codigo_hash: null,
      transaccion_id: d.transaccion_id,
    };
    if (motivo) {
      await this.dejarPorAclarar(tx, intento, motivo, aprobado);
      return { resultado: ResultadoEventoPago.POR_ACLARAR };
    }

    const pago = await tx.pago.create({
      data: {
        arrendador_id: contrato.arrendador_id,
        contrato_id,
        ...quePaga,
        monto_centavos: intento.valor_centavos,
        fecha_reportada: hoy,
        estado: EstadoPago.APROBADO,
        resuelto_en: new Date(),
        medio: MedioPago.EN_LINEA,
        es_de_prueba: true,
        registrado_por: RolSolicitante.INQUILINO,
      },
    });
    await this.cambiar(tx, intento, { ...aprobado, pago_id: pago.id });
    await registrarHecho(tx, {
      tipo: 'PAGO_EN_LINEA_APROBADO',
      contrato_id,
      pago_id: pago.id,
      quien: SISTEMA,
      antes: null,
      despues: pagoEnHecho(pago),
    });
    await revisarAcuerdoDeCuota(tx, pago.cuota_id);
    await recalcularEstadoPagoContrato(tx, contrato_id);
    await this.avisarALosDos(
      tx,
      contrato_id,
      TipoAlerta.PAGO_EN_LINEA_APROBADO,
      textoAprobado(pago),
      vinculosDelPago(pago),
    );
    return { resultado: ResultadoEventoPago.APLICADO, pago_id: pago.id };
  }

  /** El contrato pudo pasar a otra cuenta, o quien lo empezó pudo cerrar la suya. */
  private async sigueSiendoSuyo(
    tx: ClienteDeTransaccion,
    contrato: { inquilino_id: string; vinculado_en: Date | null },
    { inquilino_id }: IntentoPagoEnLinea,
  ): Promise<boolean> {
    if (contrato.inquilino_id !== inquilino_id || !contrato.vinculado_en) {
      return false;
    }
    const [fila] = await tx.$queryRaw<{ abierta: boolean }[]>`
      SELECT (baja_en IS NULL) AS abierta
      FROM "Inquilino" WHERE id = ${inquilino_id}::uuid FOR SHARE`;
    return fila?.abierta === true;
  }

  /** El proveedor lo devolvió: anula el pago, salvo que un paz y salvo vigente ya lo haya dado por hecho. */
  private async devolver(
    tx: ClienteDeTransaccion,
    intento: IntentoPagoEnLinea,
    d: Desenlace,
  ): Promise<{ resultado: ResultadoEventoPago }> {
    const deOtra =
      intento.transaccion_id !== null &&
      d.transaccion_id !== intento.transaccion_id;
    if (intento.devuelto_en || deOtra) {
      return { resultado: ResultadoEventoPago.SIN_EFECTO };
    }
    const ahora = new Date();
    const pago =
      intento.pago_id &&
      (await tx.pago.findUniqueOrThrow({ where: { id: intento.pago_id } }));
    if (!pago || pago.estado !== EstadoPago.APROBADO) {
      // Nunca contó en la cuenta, o ya lo habían anulado: solo queda dicho que se devolvió.
      await this.cambiar(tx, intento, { devuelto_en: ahora });
      return { resultado: ResultadoEventoPago.APLICADO };
    }
    if (await pazYSalvoQueLoCubre(tx, pago)) {
      await this.dejarPorAclarar(
        tx,
        intento,
        MotivoPorAclarar.DEVUELTO_CON_PAZ_Y_SALVO,
        { devuelto_en: ahora },
      );
      return { resultado: ResultadoEventoPago.POR_ACLARAR };
    }
    await marcarAnulado(
      tx,
      pago.id,
      {
        motivo: MotivoAnulacionPago.OTRO,
        mensaje: 'Se devolvió en línea. Era un pago de prueba.',
      },
      ahora,
    );
    await this.cambiar(tx, intento, { devuelto_en: ahora });
    await terminarDeAnular(
      tx,
      pago,
      SISTEMA,
      { tipo: 'PAGO_EN_LINEA_DEVUELTO' },
      ahora,
    );
    await this.avisarALosDos(
      tx,
      pago.contrato_id,
      TipoAlerta.PAGO_EN_LINEA_DEVUELTO,
      textoDevuelto(pago),
      vinculosDelPago(pago),
    );
    return { resultado: ResultadoEventoPago.APLICADO };
  }

  private async dejarPorAclarar(
    tx: ClienteDeTransaccion,
    intento: IntentoPagoEnLinea,
    motivo: MotivoPorAclarar,
    datos: Prisma.IntentoPagoEnLineaUncheckedUpdateManyInput,
  ): Promise<void> {
    await this.cambiar(tx, intento, {
      ...datos,
      por_aclarar_en: new Date(),
      motivo_por_aclarar: motivo,
    });
    await registrarHecho(tx, {
      tipo: 'PAGO_EN_LINEA_POR_ACLARAR',
      contrato_id: intento.contrato_id,
      pago_id: intento.pago_id ?? undefined,
      quien: SISTEMA,
      antes: null,
      despues: { ...intentoEnHecho(intento), motivo },
    });
    const { concepto, periodo } = intento;
    await this.avisarALosDos(
      tx,
      intento.contrato_id,
      TipoAlerta.PAGO_EN_LINEA_POR_ACLARAR,
      // Sin mes, el texto no lo nombra.
      textoPorAclarar({ concepto, periodo: periodo ?? new Date() }, motivo),
      periodo ? { periodo } : {},
    );
  }

  /** Con el contrato bloqueado nadie más lo cambia: si no aplica, algo anda mal y no queda nada a medias. */
  private async cambiar(
    tx: ClienteDeTransaccion,
    { id, estado }: IntentoPagoEnLinea,
    data: Prisma.IntentoPagoEnLineaUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await tx.intentoPagoEnLinea.updateMany({
      where: { id, estado },
      data,
    });
    if (count !== 1) {
      throw new Error('El pago en línea cambió mientras se resolvía.');
    }
  }

  private async avisarALosDos(
    tx: ClienteDeTransaccion,
    contratoId: string,
    tipo: TipoAlerta,
    mensaje: string,
    vinculos: { pago_id?: string; periodo?: Date },
  ): Promise<void> {
    await alertarAlArrendadorDelContrato(
      tx,
      contratoId,
      tipo,
      mensaje,
      vinculos,
    );
    await alertarAlInquilinoDelContrato(tx, contratoId, {
      tipo,
      mensaje,
      ...vinculos,
    });
  }
}
