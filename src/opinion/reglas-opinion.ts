import { EstadoContrato, type Opinion } from '@prisma/client';
import { mesesDeTermino, sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  type DatosFechaFinContrato,
  fechaFinParaEstadoCuenta,
} from '../common/terminacion.util';

export const DIAS_PARA_SALIR = 14;
export const DIAS_PARA_OPINAR = 60;
export const MESES_MINIMOS = 3;

const TERMINADOS: EstadoContrato[] = [
  EstadoContrato.VENCIDO,
  EstadoContrato.TERMINADO_ANTICIPADAMENTE,
];

type Guardada = Pick<Opinion, 'enviada_en' | 'publicada_en' | 'retirada_en'>;

/** El día en que sale aunque la otra parte no opine. Cambiarla no lo corre. */
export const saleEl = ({ enviada_en }: Pick<Opinion, 'enviada_en'>): Date =>
  sumarDiasUTC(hoyEnBogota(enviada_en), DIAS_PARA_SALIR);

/**
 * ÚNICA regla de si una opinión ya salió (BK4 J4). No depende de que la tarea del día haya corrido: a los 14 días salió
 * aunque nadie la haya marcado. Mientras sea falso, de ella solo se le habla a quien la escribió.
 */
export const yaSalio = (opinion: Guardada, ahora: Date): boolean =>
  opinion.publicada_en !== null || saleEl(opinion) <= hoyEnBogota(ahora);

/** Lo que pueden ver los demás. Una retirada es como si nunca hubiera existido. */
export const seVe = <O extends Guardada>(
  opinion: O | null | undefined,
  ahora: Date,
): opinion is O =>
  !!opinion && opinion.retirada_en === null && yaSalio(opinion, ahora);

export const POR_QUE_NO = [
  'YA_OPINASTE',
  'SIGUE_EN_CURSO',
  'SIN_CUENTA',
  'MUY_CORTO',
  'PASO_EL_PLAZO',
] as const;
export type PorQueNo = (typeof POR_QUE_NO)[number];

export interface ArriendoParaOpinar extends DatosFechaFinContrato {
  fecha_inicio: Date;
  vinculado_en: Date | null;
  /** De quien vivió ahí. */
  inquilino: { baja_en: Date | null };
}

/** El último día para opinar; null si el arriendo no ha terminado. */
export const ultimoDiaParaOpinar = (
  arriendo: ArriendoParaOpinar,
): Date | null =>
  TERMINADOS.includes(arriendo.estado)
    ? sumarDiasUTC(fechaFinParaEstadoCuenta(arriendo), DIAS_PARA_OPINAR)
    : null;

/** Por qué no se puede opinar de este arriendo, o null. Igual para las dos partes: nunca mira si alguna ya opinó. */
export function porQueNoSePuede(
  arriendo: ArriendoParaOpinar,
  hoy: Date,
): Exclude<PorQueNo, 'YA_OPINASTE'> | null {
  const hasta = ultimoDiaParaOpinar(arriendo);
  if (!hasta) return 'SIGUE_EN_CURSO';
  if (arriendo.vinculado_en === null || arriendo.inquilino.baja_en !== null) {
    return 'SIN_CUENTA';
  }
  const meses = mesesDeTermino(
    arriendo.fecha_inicio,
    fechaFinParaEstadoCuenta(arriendo),
  );
  if (meses < MESES_MINIMOS) return 'MUY_CORTO';
  return hoy > hasta ? 'PASO_EL_PLAZO' : null;
}
