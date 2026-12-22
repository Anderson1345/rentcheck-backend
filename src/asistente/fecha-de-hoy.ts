import { hoyEnBogota } from '../common/hoy-bogota.util';
import { fechaLarga } from '../recibo/formato-recibo';

/** De dónde sale la hora actual del asistente; las pruebas ponen la suya. */
export type Reloj = () => Date;
export const RELOJ_ASISTENTE = Symbol('RELOJ_ASISTENTE');

const DIAS_DE_LA_SEMANA = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];

/** El día de Bogotá de un instante: "martes 22 de diciembre de 2026 (2026-12-22)". */
export function describirHoy(ahora: Date): string {
  const hoy = hoyEnBogota(ahora);
  return `${DIAS_DE_LA_SEMANA[hoy.getUTCDay()]} ${fechaLarga(hoy)} (${hoy.toISOString().slice(0, 10)})`;
}
