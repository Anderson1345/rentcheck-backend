import type {
  ConceptoPago,
  EstadoAcuerdoPago,
  EstadoPago,
  MedioPago,
  Prisma,
} from '@prisma/client';
import type {
  AcuerdoVigenteDto,
  CuotaConEstadoDto,
} from './dto-acuerdo-vigente';
import { type EstadoPeriodo, estadoDeLoQueSeDebe } from './estado-de-pago.util';
import { sumar } from './sumar';

/** Lo que cubre un acuerdo: un mes, el saldo de antes o un cobro aparte. */
export interface CubiertoParaCuenta {
  concepto: ConceptoPago;
  /** Solo si es un mes. */
  periodo: Date | null;
  cobro_arreglo_id: string | null;
  valor_centavos: number;
}

export interface CuotaParaCuenta {
  id: string;
  numero: number;
  valor_centavos: number;
  vence: Date;
  pagos: {
    estado: EstadoPago;
    monto_centavos: number;
    medio: MedioPago | null;
  }[];
}

export interface AcuerdoParaCuenta {
  id: string;
  estado: EstadoAcuerdoPago;
  /** De lo más viejo a lo más nuevo. */
  cubiertos: CubiertoParaCuenta[];
  cuotas: CuotaParaCuenta[];
}

/** Todos los que se aceptaron, también los que ya no están vigentes: lo que se pagó en ellos se queda donde cubrió. */
export const SELECT_ACUERDOS_PARA_CUENTA = {
  where: { aceptado_en: { not: null } },
  orderBy: { aceptado_en: 'asc' },
  select: {
    id: true,
    estado: true,
    cubiertos: {
      orderBy: { orden: 'asc' },
      select: {
        concepto: true,
        periodo: true,
        cobro_arreglo_id: true,
        valor_centavos: true,
      },
    },
    cuotas: {
      orderBy: { numero: 'asc' },
      select: {
        id: true,
        numero: true,
        valor_centavos: true,
        vence: true,
        pagos: {
          where: { estado: { in: ['APROBADO', 'PENDIENTE'] } },
          select: { estado: true, monto_centavos: true, medio: true },
        },
      },
    },
  },
} satisfies Prisma.Contrato$acuerdos_pagoArgs;

/** Lo que se paga: un mes, el saldo de antes o un cobro. */
export interface QueSeDebe {
  concepto: ConceptoPago;
  periodo?: Date | null;
  cobro_arreglo_id?: string | null;
}

export const esLoMismo = (a: QueSeDebe, b: QueSeDebe): boolean =>
  a.concepto === b.concepto &&
  (a.concepto !== 'CANON' ||
    a.periodo?.toISOString().slice(0, 7) ===
      b.periodo?.toISOString().slice(0, 7)) &&
  (a.concepto !== 'ARREGLO' || a.cobro_arreglo_id === b.cobro_arreglo_id);

const pagadoDeCuota = (cuota: CuotaParaCuenta): number =>
  sumar(
    cuota.pagos
      .filter((p) => p.estado === 'APROBADO')
      .map((p) => p.monto_centavos),
  );

/**
 * ÚNICA función que dice qué pagó cada peso de un acuerdo (BK2 G5): lo pagado en todas las cuotas llena lo cubierto en
 * orden, de lo más viejo a lo más nuevo, sin importar de cuál cuota sea.
 */
export function loQueCubrio<
  C extends CubiertoParaCuenta,
  Q extends CuotaParaCuenta,
>(acuerdo: {
  cubiertos: C[];
  cuotas: Q[];
}): (C & { abonado_centavos: number })[] {
  let queda = sumar(acuerdo.cuotas.map(pagadoDeCuota));
  return acuerdo.cubiertos.map((cubierto) => {
    const abonado_centavos = Math.min(queda, cubierto.valor_centavos);
    queda -= abonado_centavos;
    return { ...cubierto, abonado_centavos };
  });
}

/** Lo que las cuotas de todos los acuerdos le abonaron a algo. */
export const abonadoPorAcuerdos = (
  acuerdos: AcuerdoParaCuenta[],
  que: QueSeDebe,
): number =>
  sumar(
    acuerdos
      .flatMap((a) => loQueCubrio(a))
      .filter((c) => esLoMismo(c, que))
      .map((c) => c.abonado_centavos),
  );

export type CuotaConEstado<Q extends CuotaParaCuenta = CuotaParaCuenta> = Q & {
  pagado_centavos: number;
  pendiente_centavos: number;
  estado: EstadoPeriodo;
};

/** El mismo estado de un mes. Un efectivo por confirmar tampoco la pone en revisión. */
export function cuotasConEstado<Q extends CuotaParaCuenta>(
  cuotas: Q[],
  hoy: Date,
): CuotaConEstado<Q>[] {
  return cuotas.map((cuota) => {
    const pagado_centavos = pagadoDeCuota(cuota);
    return {
      ...cuota,
      pagado_centavos,
      pendiente_centavos: Math.max(0, cuota.valor_centavos - pagado_centavos),
      estado: estadoDeLoQueSeDebe({
        a_pagar: cuota.valor_centavos,
        aprobado: pagado_centavos,
        por_revisar: cuota.pagos.some(
          (p) => p.estado === 'PENDIENTE' && p.medio !== 'EFECTIVO',
        ),
        limite: cuota.vence,
        hoy,
      }),
    };
  });
}

export const cuotaVencida = ({ estado }: { estado: EstadoPeriodo }): boolean =>
  estado === 'VENCIDO' || estado === 'PARCIAL';

/** La primera sin completar. */
export const laQueToca = (
  cuotas: { id: string; pendiente_centavos: number }[],
): string | null => cuotas.find((c) => c.pendiente_centavos > 0)?.id ?? null;

/** La cuota sin sus pagos: así sale en las respuestas. */
export const sinPagos = ({
  id,
  numero,
  valor_centavos,
  vence,
  pagado_centavos,
  pendiente_centavos,
  estado,
}: CuotaConEstado): CuotaConEstadoDto => ({
  id,
  numero,
  valor_centavos,
  vence,
  pagado_centavos,
  pendiente_centavos,
  estado,
});

export const acuerdoVigente = <A extends { estado: EstadoAcuerdoPago }>(
  acuerdos: A[],
): A | null => acuerdos.find((a) => a.estado === 'VIGENTE') ?? null;

/** Lo que un acuerdo vigente dice de algo que cubre. */
export interface EnAcuerdo {
  /** Lo que falta pagar de eso en las cuotas. */
  falta_centavos: number;
  /** Con una cuota vencida, lo cubierto vuelve a contar como mora. */
  con_cuota_vencida: boolean;
  /** La que toca pagar. */
  cuota_id: string | null;
}

/** El vigente, como sale en las respuestas de cuenta; null si no hay. */
export function acuerdoEnLaCuenta(
  acuerdos: AcuerdoParaCuenta[],
  hoy: Date,
): AcuerdoVigenteDto | null {
  const vigente = acuerdoVigente(acuerdos);
  if (!vigente) return null;
  const cuotas = cuotasConEstado(vigente.cuotas, hoy);
  return {
    id: vigente.id,
    pendiente_centavos: sumar(cuotas.map((c) => c.pendiente_centavos)),
    cuotas: cuotas.map(sinPagos),
    cuota_que_toca: laQueToca(cuotas),
    con_cuota_vencida: cuotas.some(cuotaVencida),
    cubre_saldo_anterior: vigente.cubiertos.some(
      (c) => c.concepto === 'SALDO_ANTERIOR',
    ),
    cobros_arreglo: vigente.cubiertos.flatMap((c) => c.cobro_arreglo_id ?? []),
  };
}

export function enAcuerdo(
  acuerdos: AcuerdoParaCuenta[],
  que: QueSeDebe,
  hoy: Date,
): EnAcuerdo | null {
  const vigente = acuerdoVigente(acuerdos);
  const cubierto =
    vigente && loQueCubrio(vigente).find((c) => esLoMismo(c, que));
  if (!cubierto) return null;
  const cuotas = cuotasConEstado(vigente.cuotas, hoy);
  return {
    falta_centavos: cubierto.valor_centavos - cubierto.abonado_centavos,
    con_cuota_vencida: cuotas.some(cuotaVencida),
    cuota_id: laQueToca(cuotas),
  };
}
