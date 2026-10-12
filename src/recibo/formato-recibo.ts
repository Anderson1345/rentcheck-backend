import { formatearCentavosAPesos } from '../contrato/plantillas-contrato';
import { hoyEnBogota } from '../common/hoy-bogota.util';

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** Un día de negocio (`@db.Date`, medianoche UTC): "2 de octubre de 2026". */
export function fechaLarga(dia: Date): string {
  return `${dia.getUTCDate()} de ${MESES[dia.getUTCMonth()]} de ${dia.getUTCFullYear()}`;
}

/** Un instante, como el día de Bogotá en que ocurrió: "2 de octubre de 2026". */
export function fechaLargaBogota(instante: Date): string {
  return fechaLarga(hoyEnBogota(instante));
}

/** "octubre de 2026" del mes que cubre un período. */
export function mesYAnio(periodo: Date): string {
  return `${MESES[periodo.getUTCMonth()]} de ${periodo.getUTCFullYear()}`;
}

/** Centavos como pesos: "$1.500.000". */
export function montoEnPesos(centavos: number): string {
  return formatearCentavosAPesos(centavos);
}
