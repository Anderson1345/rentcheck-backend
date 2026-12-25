import type {
  ConceptoPago,
  EstadoPago,
  MedioPago,
  Prisma,
} from '@prisma/client';
import {
  abonadoPorAcuerdos,
  type AcuerdoParaCuenta,
  type EnAcuerdo,
  enAcuerdo,
  SELECT_ACUERDOS_PARA_CUENTA,
} from './acuerdo-cuenta.util';
import { estadoDeLoQueSeDebe, type EstadoPeriodo } from './estado-de-pago.util';
import { sumar } from './sumar';
import { aPagarDelMes, faltaDelMes } from './valor-del-mes.util';

export type { EstadoPeriodo };

export interface DatosContratoParaEstadoCuenta {
  fecha_inicio: Date; // @db.Date de Prisma (medianoche UTC)
  fecha_fin: Date; // @db.Date de Prisma
  dia_pago: number; // 1-31
  /**
   * Canon VIGENTE hoy (el último tras todos los incrementos aplicados). El
   * canon de un período pasado se deriva del historial de incrementos.
   */
  canon_centavos: number;
  /**
   * Primer mes que lleva RentCheck (BK1 F3): los anteriores no se generan. null: desde el inicio. Obligatorio en el
   * tipo para que ningún llamador olvide leerlo.
   */
  cuentas_desde: Date | null;
}

export interface DatosIncrementoParaEstadoCuenta {
  fecha_aplicacion: Date; // @db.Date de Prisma
  canon_anterior_centavos: number;
  canon_nuevo_centavos: number;
}

export interface DatosPagoParaEstadoCuenta {
  periodo: Date; // primer día del mes que cubre (ver Pago.periodo, se agrega en B0.2-B)
  estado: EstadoPago;
  monto_centavos: number;
  /**
   * Obligatorio en el tipo para que nadie olvide leerlo: un EFECTIVO por confirmar no trae comprobante, así que
   * no pone el período en revisión ni saca el contrato de mora (BK1 F2).
   */
  medio: MedioPago | null;
  /** Un abono al saldo de antes no paga ningún mes. Obligatorio por la misma razón. */
  concepto: ConceptoPago;
}

/** Lo que se acordó descontar del canon de un mes (BK2 G3). */
export interface DescuentoParaCuenta {
  periodo: Date; // primer día del mes
  valor_centavos: number;
}

/**
 * Lo que cambia la cuenta y no todos los contratos tienen. Es un parámetro obligatorio de `calcularCuenta` para que
 * ningún llamador lo olvide.
 */
export interface ExtrasDeCuenta {
  /** Solo los vigentes: uno que se quitó no se lee. */
  descuentos_canon: DescuentoParaCuenta[];
  /** Los que se aceptaron, vigentes o no (BK2 G5): lo que pagaron sus cuotas abona a lo que cubrían. */
  acuerdos_pago: AcuerdoParaCuenta[];
}

/** Se agrega a todo `select` de un contrato cuya cuenta se vaya a calcular. */
export const SELECT_EXTRAS_DE_CUENTA = {
  descuentos_canon: {
    where: { quitado_en: null },
    select: { periodo: true, valor_centavos: true },
  },
  acuerdos_pago: SELECT_ACUERDOS_PARA_CUENTA,
} as const satisfies Prisma.ContratoSelect;

/** Completa los que falten: solo para funciones puras que reciben datos hechos a mano. */
export const extrasDe = (datos: Partial<ExtrasDeCuenta>): ExtrasDeCuenta => ({
  descuentos_canon: datos.descuentos_canon ?? [],
  acuerdos_pago: datos.acuerdos_pago ?? [],
});

export interface PeriodoEstadoCuenta {
  periodo: Date; // primer día del mes que cubre
  fecha_limite: Date; // fecha límite de pago de ese período
  canon_vigente_centavos: number;
  /** Los pagos APROBADOS de ese período y lo que le abonaron las cuotas de un acuerdo. */
  monto_aprobado_centavos: number;
  estado: EstadoPeriodo;
  /** Solo si el mes tiene descuento. Lo que falta se calcula con `faltaDelMes`, nunca contra el canon a secas. */
  descuento_centavos?: number;
  /** Solo si lo cubre un acuerdo VIGENTE. Si es mora lo dice `estaEnMora`, nunca `estado` a secas. */
  acuerdo?: EnAcuerdo;
}

export type EstadoPagoContratoDerivado = 'AL_DIA' | 'PENDIENTE' | 'EN_MORA';

export interface RespuestaEstadoCuenta {
  estadoPago: 'al_dia' | 'en_mora' | 'pendiente';
  periodos: Array<{
    periodo: Date;
    fechaLimite: Date;
    canonVigenteCentavos: number;
    estado: EstadoPeriodo;
    montoAprobadoCentavos: number;
    descuentoCentavos: number;
    aPagarCentavos: number;
    en_acuerdo: boolean;
    en_mora: boolean;
    /** Referencia de pago del período (P1-B1); solo cuando se pide (estado de cuenta del inquilino). */
    referencia?: string;
  }>;
}

function ultimoDiaDelMesUTC(anio: number, mesIndiceCero: number): number {
  return new Date(Date.UTC(anio, mesIndiceCero + 1, 0)).getUTCDate();
}

function fechaConDiaAjustadoUTC(
  anio: number,
  mesIndiceCero: number,
  diaDeseado: number,
): Date {
  const ultimoDia = ultimoDiaDelMesUTC(anio, mesIndiceCero);
  const diaAjustado = Math.min(diaDeseado, ultimoDia);
  return new Date(Date.UTC(anio, mesIndiceCero, diaAjustado));
}

/**
 * Primer día con día-de-mes igual a `diaPago` (ajustado si el mes es más
 * corto) que sea igual o posterior a `fechaInicioPeriodo`. El ajuste de
 * día se recalcula mes a mes: no arrastra el recorte de un mes corto al
 * mes siguiente.
 */
function calcularFechaLimitePeriodo(
  diaPago: number,
  fechaInicioPeriodo: Date,
): Date {
  const anio = fechaInicioPeriodo.getUTCFullYear();
  const mes = fechaInicioPeriodo.getUTCMonth();

  const candidatoMismoMes = fechaConDiaAjustadoUTC(anio, mes, diaPago);
  if (candidatoMismoMes.getTime() >= fechaInicioPeriodo.getTime()) {
    return candidatoMismoMes;
  }

  return fechaConDiaAjustadoUTC(anio, mes + 1, diaPago);
}

function sumarUnDiaUTC(fecha: Date): Date {
  return new Date(
    Date.UTC(
      fecha.getUTCFullYear(),
      fecha.getUTCMonth(),
      fecha.getUTCDate() + 1,
    ),
  );
}

function mismoMesCalendarioUTC(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth()
  );
}

/**
 * Canon que rige en `fechaLimite`. `contrato.canon_centavos` es el canon
 * vigente hoy, así que el de un período pasado sale del historial:
 * - sin incrementos: el del contrato;
 * - fecha límite anterior al primer incremento: su `canon_anterior`;
 * - en otro caso: el `canon_nuevo` del incremento más reciente con
 *   `fecha_aplicacion <= fechaLimite`.
 */
function canonVigenteEn(
  contrato: DatosContratoParaEstadoCuenta,
  incrementos: DatosIncrementoParaEstadoCuenta[],
  fechaLimite: Date,
): number {
  if (incrementos.length === 0) {
    return contrato.canon_centavos;
  }

  const primero = incrementos.reduce((masAntiguo, actual) =>
    actual.fecha_aplicacion.getTime() < masAntiguo.fecha_aplicacion.getTime()
      ? actual
      : masAntiguo,
  );
  if (fechaLimite.getTime() < primero.fecha_aplicacion.getTime()) {
    return primero.canon_anterior_centavos;
  }

  const masReciente = incrementos
    .filter(
      (incremento) =>
        incremento.fecha_aplicacion.getTime() <= fechaLimite.getTime(),
    )
    .reduce((masRecienteHastaAhora, actual) =>
      actual.fecha_aplicacion.getTime() >
      masRecienteHastaAhora.fecha_aplicacion.getTime()
        ? actual
        : masRecienteHastaAhora,
    );
  return masReciente.canon_nuevo_centavos;
}

/** La cuenta de un contrato que no tiene nada más (BK2 R11). Con los datos de la base se usa `calcularCuenta`. */
export function calcularEstadoCuenta(
  contrato: DatosContratoParaEstadoCuenta,
  incrementos: DatosIncrementoParaEstadoCuenta[],
  pagos: DatosPagoParaEstadoCuenta[],
  hoy: Date,
): PeriodoEstadoCuenta[] {
  return calcularCuenta(contrato, incrementos, pagos, extrasDe({}), hoy);
}

export function calcularCuenta(
  contrato: DatosContratoParaEstadoCuenta,
  incrementos: DatosIncrementoParaEstadoCuenta[],
  pagos: DatosPagoParaEstadoCuenta[],
  extras: ExtrasDeCuenta,
  hoy: Date,
): PeriodoEstadoCuenta[] {
  const periodos: PeriodoEstadoCuenta[] = [];
  const pagosDeMeses = pagos.filter((pago) => pago.concepto === 'CANON');
  let inicioPeriodo = contrato.fecha_inicio;
  let esElPrimero = true;

  while (
    inicioPeriodo.getTime() <= hoy.getTime() &&
    inicioPeriodo.getTime() <= contrato.fecha_fin.getTime()
  ) {
    const fechaLimiteCalculada = calcularFechaLimitePeriodo(
      contrato.dia_pago,
      inicioPeriodo,
    );

    // B-92 (Contexto 5.15): los períodos se generan "desde la fecha de inicio hasta la fecha de fin" y la
    // fecha límite de cada uno es el día de pago de ese mes. Un día de pago posterior a la fecha de fin
    // ya no es de este contrato: no genera período. Antes se generaba uno más, con la fecha límite
    // recortada a la fecha de fin (un contrato de 12 meses mostraba 13 períodos y quedaba en mora
    // aunque estuviera pagado). La única excepción es un contrato más corto que su primer día de pago,
    // que conserva un único período que vence en su fecha de fin.
    if (
      !esElPrimero &&
      fechaLimiteCalculada.getTime() > contrato.fecha_fin.getTime()
    ) {
      break;
    }
    esElPrimero = false;

    // La clave de mes se calcula sobre la fecha límite SIN el tope de
    // fecha_fin: el recorte (solo el del período único de un contrato más corto
    // que su primer día de pago) no debe cambiar a qué mes calendario pertenece.
    const clavePeriodo = new Date(
      Date.UTC(
        fechaLimiteCalculada.getUTCFullYear(),
        fechaLimiteCalculada.getUTCMonth(),
        1,
      ),
    );

    if (
      contrato.cuentas_desde &&
      clavePeriodo.getTime() < contrato.cuentas_desde.getTime()
    ) {
      inicioPeriodo = sumarUnDiaUTC(fechaLimiteCalculada);
      continue;
    }

    const fechaLimite =
      fechaLimiteCalculada.getTime() > contrato.fecha_fin.getTime()
        ? contrato.fecha_fin
        : fechaLimiteCalculada;

    const canonVigente = canonVigenteEn(contrato, incrementos, fechaLimite);

    const pagosDelPeriodo = pagosDeMeses.filter((pago) =>
      mismoMesCalendarioUTC(pago.periodo, clavePeriodo),
    );
    const esteMes = { concepto: 'CANON' as const, periodo: clavePeriodo };
    const montoAprobado =
      sumar(
        pagosDelPeriodo
          .filter((pago) => pago.estado === 'APROBADO')
          .map((pago) => pago.monto_centavos),
      ) + abonadoPorAcuerdos(extras.acuerdos_pago, esteMes);
    const acuerdo = enAcuerdo(extras.acuerdos_pago, esteMes, hoy);
    const hayPagoEnRevision = pagosDelPeriodo.some(
      (pago) => pago.estado === 'PENDIENTE' && pago.medio !== 'EFECTIVO',
    );

    const descuento = sumar(
      extras.descuentos_canon
        .filter((d) => mismoMesCalendarioUTC(d.periodo, clavePeriodo))
        .map((d) => d.valor_centavos),
    );

    const estado = estadoDeLoQueSeDebe({
      a_pagar: canonVigente - descuento,
      aprobado: montoAprobado,
      por_revisar: hayPagoEnRevision,
      limite: fechaLimite,
      hoy,
    });

    periodos.push({
      periodo: clavePeriodo,
      fecha_limite: fechaLimite,
      canon_vigente_centavos: canonVigente,
      monto_aprobado_centavos: montoAprobado,
      estado,
      ...(descuento > 0 ? { descuento_centavos: descuento } : {}),
      ...(acuerdo ? { acuerdo } : {}),
    });

    inicioPeriodo = sumarUnDiaUTC(fechaLimiteCalculada);
  }

  return periodos;
}

/** Lo que falta de un mes y no está en un acuerdo vigente: lo único que se puede pagar directo. */
export const faltaFueraDelAcuerdo = (periodo: PeriodoEstadoCuenta): number =>
  Math.max(0, faltaDelMes(periodo) - (periodo.acuerdo?.falta_centavos ?? 0));

/**
 * ÚNICA regla de qué mes está en mora: vencido sin pagar, o pagado en parte. Uno que cubre un acuerdo vigente no, mientras
 * ninguna cuota esté vencida y no le falte nada por fuera del acuerdo (BK2 G5).
 */
export const estaEnMora = <P extends PeriodoEstadoCuenta>(
  periodo: P,
): periodo is P & { estado: 'VENCIDO' | 'PARCIAL' } =>
  (periodo.estado === 'VENCIDO' || periodo.estado === 'PARCIAL') &&
  (!periodo.acuerdo ||
    periodo.acuerdo.con_cuota_vencida ||
    faltaFueraDelAcuerdo(periodo) > 0);

/**
 * Deriva el estado de pago del contrato a partir de sus períodos:
 * `PENDIENTE` si todavía no hay ningún período generado, o si los que hay
 * están todos `PENDIENTE` (ninguno ha vencido ni se ha pagado: contrato
 * recién iniciado); `EN_MORA` si algún período está en mora (`estaEnMora`);
 * `AL_DIA` en cualquier otro caso (al menos un período ya resuelto —
 * `PAGADO` o `EN_REVISION` — y ninguno vencido).
 */
export function derivarEstadoPagoContrato(
  periodos: PeriodoEstadoCuenta[],
): EstadoPagoContratoDerivado {
  if (
    periodos.length === 0 ||
    periodos.every((periodo) => periodo.estado === 'PENDIENTE')
  ) {
    return 'PENDIENTE';
  }
  return periodos.some(estaEnMora) ? 'EN_MORA' : 'AL_DIA';
}

/**
 * Da forma a la respuesta pública de los endpoints de estado de cuenta
 * (`GET /contratos/:id/estado-cuenta` y `GET /inquilino/mi-contrato/estado-cuenta`).
 * Con `referenciaDe` cada período lleva su `referencia` de pago (P1-B1); sin ella la forma no cambia.
 */
export function construirRespuestaEstadoCuenta(
  periodos: PeriodoEstadoCuenta[],
  referenciaDe?: (periodo: Date) => string,
): RespuestaEstadoCuenta {
  const estadoDerivado = derivarEstadoPagoContrato(periodos);
  const estadoPago =
    estadoDerivado === 'AL_DIA'
      ? 'al_dia'
      : estadoDerivado === 'EN_MORA'
        ? 'en_mora'
        : 'pendiente';

  return {
    estadoPago,
    periodos: periodos.map((periodo) => ({
      periodo: periodo.periodo,
      fechaLimite: periodo.fecha_limite,
      canonVigenteCentavos: periodo.canon_vigente_centavos,
      estado: periodo.estado,
      montoAprobadoCentavos: periodo.monto_aprobado_centavos,
      descuentoCentavos: periodo.descuento_centavos ?? 0,
      aPagarCentavos: aPagarDelMes(periodo),
      en_acuerdo: periodo.acuerdo !== undefined,
      en_mora: estaEnMora(periodo),
      ...(referenciaDe ? { referencia: referenciaDe(periodo.periodo) } : {}),
    })),
  };
}
