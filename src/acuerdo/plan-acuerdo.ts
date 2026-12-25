import { BadRequestException } from '@nestjs/common';
import { esLoMismo, type QueSeDebe } from '../common/acuerdo-cuenta.util';
import { diasEntreUTC, sumarMesesUTC } from '../common/fechas-contrato.util';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { sumar } from '../common/sumar';
import { repartir } from '../servicio/reparto/repartir.util';

export const MINIMO_DE_CUOTAS = 2;
export const MAXIMO_DE_CUOTAS = 24;
/** Lo que cabe en un solo pago. */
export const MAXIMO_DE_CUOTA = 2_000_000_000;
/** Más allá, casi siempre es un año mal escrito. */
const MAXIMO_DE_DIAS = 5 * 366;

/** Algo que se debe hoy, con lo que falta. */
export interface Deuda extends QueSeDebe {
  periodo: Date | null;
  cobro_arreglo_id: string | null;
  valor_centavos: number;
  /** Desde cuándo se debe: decide el orden. El saldo de antes va siempre primero. */
  desde: Date;
  /** El acuerdo vigente ya lo cubre. */
  en_acuerdo: boolean;
}

export interface Cuota {
  numero: number;
  valor_centavos: number;
  vence: Date;
}

/** De lo más viejo a lo más nuevo: en ese orden lo llenan las cuotas. */
export function ordenarDeudas<
  D extends Pick<Deuda, 'concepto' | 'desde' | 'periodo' | 'cobro_arreglo_id'>,
>(deudas: D[]): D[] {
  const clave = (d: D) =>
    [
      d.concepto === 'SALDO_ANTERIOR' ? '0' : '1',
      d.desde.toISOString(),
      d.concepto === 'CANON' ? '0' : '1',
      d.cobro_arreglo_id ?? '',
    ].join(' ');
  return [...deudas].sort((a, b) => (clave(a) < clave(b) ? -1 : 1));
}

/** Lo que cubriría: lo que se escogió y, si ya hay un acuerdo vigente, todo lo que a ese le falta. */
export function escogerDeudas(deudas: Deuda[], escogidas: QueSeDebe[]) {
  const cubre = deudas.filter(
    (d) => d.en_acuerdo || escogidas.some((e) => esLoMismo(e, d)),
  );
  return {
    cubre,
    /** Se escogió, pero hoy no se debe. */
    no_se_debe: escogidas.filter((e) => !cubre.some((d) => esLoMismo(d, e))),
  };
}

/** La huella de la deuda que se vio: si cambia un valor, o qué se debe, cambia. */
export const huellaDeDeuda = (
  cubre: Pick<
    Deuda,
    'concepto' | 'periodo' | 'cobro_arreglo_id' | 'valor_centavos'
  >[],
): string =>
  calcularHuellaDeCuerpo(
    cubre.map((d) => [
      d.concepto,
      d.periodo?.toISOString().slice(0, 7) ?? null,
      d.cobro_arreglo_id,
      d.valor_centavos,
    ]),
  );

const invalidas = (mensaje: string) =>
  new BadRequestException({ codigo: 'CUOTAS_INVALIDAS', mensaje });

/**
 * Las cuotas: iguales, en pesos enteros y con la suma exacta, o las que escribieron. Sin intereses: siempre suman lo que
 * se debe, ni un peso más.
 */
export function armarCuotas(
  total: number,
  pedido: {
    iguales?: { cantidad: number; primera: Date };
    cuotas?: { valor_centavos: number; vence: Date }[];
  },
  hoy: Date,
): Cuota[] {
  if (Boolean(pedido.iguales) === Boolean(pedido.cuotas)) {
    throw invalidas('Di cuántas cuotas iguales, o escribe cada una. Solo una.');
  }
  const cuotas = pedido.iguales
    ? iguales(total, pedido.iguales)
    : pedido.cuotas!.map(({ valor_centavos, vence }) => ({
        valor_centavos,
        vence,
      }));
  if (cuotas.some((c) => c.valor_centavos < 100)) {
    throw invalidas('Son demasiadas cuotas para ese valor.');
  }
  if (cuotas.some((c) => c.valor_centavos > MAXIMO_DE_CUOTA)) {
    throw invalidas(
      'Cada cuota puede ser de hasta 20 millones. Usa más cuotas.',
    );
  }
  if (sumar(cuotas.map((c) => c.valor_centavos)) !== total) {
    throw new BadRequestException({
      codigo: 'CUOTAS_INVALIDAS',
      mensaje: 'Las cuotas deben sumar exactamente lo que se debe.',
      detalles: { total_centavos: total },
    });
  }
  if (cuotas[0].vence < hoy) {
    throw invalidas('La primera cuota no puede ser antes de hoy.');
  }
  if (cuotas.some((c, i) => i > 0 && c.vence <= cuotas[i - 1].vence)) {
    throw invalidas('Cada cuota debe ser después de la anterior.');
  }
  if (diasEntreUTC(hoy, cuotas[cuotas.length - 1].vence) > MAXIMO_DE_DIAS) {
    throw invalidas('La última cuota queda a más de cinco años.');
  }
  return cuotas.map((c, i) => ({ numero: i + 1, ...c }));
}

function iguales(
  total: number,
  { cantidad, primera }: { cantidad: number; primera: Date },
): Omit<Cuota, 'numero'>[] {
  const claves = Array.from({ length: cantidad }, (_, i) =>
    String(i).padStart(2, '0'),
  );
  const valores = repartir(
    total,
    claves.map((clave) => ({ clave, peso: 1 })),
  );
  return claves.map((clave, i) => ({
    valor_centavos: valores.get(clave)!,
    vence: sumarMesesUTC(primera, i),
  }));
}

/** Cuánto saldría cada mes: el arriendo de siempre y las cuotas de ese mes. */
export function pagoPorMes(cuotas: Cuota[], arriendo_centavos: number) {
  const meses = new Map<string, number>();
  const ultimo = cuotas[cuotas.length - 1].vence.toISOString().slice(0, 7);
  const { vence } = cuotas[0];
  let mes = new Date(Date.UTC(vence.getUTCFullYear(), vence.getUTCMonth(), 1));
  while (mes.toISOString().slice(0, 7) <= ultimo) {
    meses.set(mes.toISOString().slice(0, 7), 0);
    mes = sumarMesesUTC(mes, 1);
  }
  for (const cuota of cuotas) {
    const clave = cuota.vence.toISOString().slice(0, 7);
    meses.set(clave, meses.get(clave)! + cuota.valor_centavos);
  }
  return [...meses].map(([clave, cuotas_centavos]) => ({
    mes: clave,
    arriendo_centavos,
    cuotas_centavos,
    total_centavos: arriendo_centavos + cuotas_centavos,
  }));
}
