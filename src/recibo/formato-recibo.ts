import type { ConceptoPago } from '@prisma/client';
import type { MedioPago } from '@prisma/client';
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

const MEDIO_EN_TEXTO: Record<MedioPago, string> = {
  EFECTIVO: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
  CONSIGNACION: 'Consignación',
  OTRO: 'Otro medio',
  EN_LINEA: 'En línea, de prueba',
};

export function medioEnTexto(medio: MedioPago): string {
  return MEDIO_EN_TEXTO[medio];
}

const SIN_MES: Record<Exclude<ConceptoPago, 'CANON'>, string> = {
  SALDO_ANTERIOR: 'Saldo de antes',
  ARREGLO: 'Parte de un arreglo',
  CUOTA_ACUERDO: 'Cuota de un acuerdo de pago',
};

/** Qué paga un recibo, en el PDF y en la página pública: el mes, o lo que no es de ningún mes. */
export function loQueCubre(pago: {
  periodo: Date;
  concepto: ConceptoPago;
}): string {
  return pago.concepto === 'CANON'
    ? mesYAnio(pago.periodo)
    : SIN_MES[pago.concepto];
}
