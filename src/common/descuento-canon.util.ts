import type { EstadoContrato } from '@prisma/client';
import type {
  DescuentoParaCuenta,
  PeriodoEstadoCuenta,
} from './estado-cuenta.util';
import { sumar } from './sumar';
import { faltaDelMes } from './valor-del-mes.util';

/** Art. 27 de la Ley 820: en un mes no se descuenta más del 30 % del canon. Fuera de vivienda se usa el mismo reparto. */
export const PORCENTAJE_MAXIMO_DE_DESCUENTO = 30;
/** Diez años: un descuento más largo casi siempre es un valor mal escrito. */
export const MAXIMO_MESES_DE_DESCUENTO = 120;

/** En pesos enteros: nadie paga un arriendo con centavos. */
const topeDelMes = (canonCentavos: number): number =>
  Math.floor((canonCentavos * PORCENTAJE_MAXIMO_DE_DESCUENTO) / 10_000) * 100;

const mesSiguiente = (periodo: Date): Date =>
  new Date(Date.UTC(periodo.getUTCFullYear(), periodo.getUTCMonth() + 1, 1));
const primerDia = (fecha: Date): Date =>
  new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), 1));

/**
 * ÚNICA cuenta de un descuento por mes (BK2 G3): desde el primer mes que no esté pagado, por revisar ni en un acuerdo, hasta el tope de
 * cada uno (contando otros descuentos y lo que falta por pagar), y lo que sobre sigue en los siguientes. La suma es
 * exactamente el valor. Los meses que aún no existen usan el canon de hoy. null si pasa de MAXIMO_MESES_DE_DESCUENTO.
 */
export function repartirDescuento(datos: {
  valor_centavos: number;
  /** Los que ya existen hoy, con sus descuentos. */
  periodos: PeriodoEstadoCuenta[];
  /** El canon vigente hoy. */
  canon_centavos: number;
  /** El primer mes de la cuenta, por si todavía no hay ninguno. */
  desde: Date;
  /** Meses con un pago sin responder, sea cual sea el medio. */
  por_revisar: Date[];
  /** Los que ya tiene el contrato. */
  descuentos: DescuentoParaCuenta[];
}): DescuentoParaCuenta[] | null {
  const porRevisar = new Set(
    datos.por_revisar.map((f) => primerDia(f).getTime()),
  );
  const reparto: DescuentoParaCuenta[] = [];
  let falta = datos.valor_centavos;
  const agregar = (periodo: Date, cabe: number) => {
    const valor_centavos = Math.min(falta, Math.max(0, cabe));
    if (valor_centavos === 0) return;
    reparto.push({ periodo, valor_centavos });
    falta -= valor_centavos;
  };
  for (const p of datos.periodos) {
    if (
      p.estado === 'PAGADO' ||
      p.estado === 'EN_REVISION' ||
      // Lo que falta de ese mes ya quedó en cuotas (BK2 G5).
      p.acuerdo ||
      porRevisar.has(p.periodo.getTime())
    ) {
      continue;
    }
    agregar(
      p.periodo,
      Math.min(
        topeDelMes(p.canon_vigente_centavos) - (p.descuento_centavos ?? 0),
        faltaDelMes(p),
      ),
    );
  }
  const ultimo = datos.periodos.at(-1);
  let mes = ultimo ? mesSiguiente(ultimo.periodo) : primerDia(datos.desde);
  for (let i = 0; falta > 0 && i < MAXIMO_MESES_DE_DESCUENTO; i += 1) {
    agregar(
      mes,
      topeDelMes(datos.canon_centavos) - descuentoDe(mes, datos.descuentos),
    );
    mes = mesSiguiente(mes);
  }
  return falta > 0 ? null : reparto;
}

const descuentoDe = (mes: Date, descuentos: DescuentoParaCuenta[]): number =>
  sumar(
    descuentos
      .filter((d) => d.periodo.getTime() === mes.getTime())
      .map((d) => d.valor_centavos),
  );

/**
 * Lo que quedó para meses que el contrato terminado ya no tuvo. RentCheck solo lo muestra: no lo paga ni lo compensa.
 */
export function saldoAFavorDe(
  estado: EstadoContrato,
  periodos: PeriodoEstadoCuenta[],
  descuentos: DescuentoParaCuenta[],
): number {
  if (estado !== 'VENCIDO' && estado !== 'TERMINADO_ANTICIPADAMENTE') return 0;
  return sumar(
    descuentosPorVenir(periodos, descuentos).map((d) => d.valor_centavos),
  );
}

/** Los de meses que la cuenta todavía no tiene, del más próximo al más lejano. */
export function descuentosPorVenir(
  periodos: PeriodoEstadoCuenta[],
  descuentos: DescuentoParaCuenta[],
): DescuentoParaCuenta[] {
  const conPeriodo = new Set(periodos.map((p) => p.periodo.getTime()));
  const porMes = new Map<number, number>();
  for (const { periodo, valor_centavos } of descuentos) {
    const mes = periodo.getTime();
    if (!conPeriodo.has(mes)) {
      porMes.set(mes, (porMes.get(mes) ?? 0) + valor_centavos);
    }
  }
  return [...porMes]
    .sort(([a], [b]) => a - b)
    .map(([mes, valor_centavos]) => ({
      periodo: new Date(mes),
      valor_centavos,
    }));
}
