import { MotivoAnulacionPago, MotivoRechazoPago } from '@prisma/client';

// Textos de las alertas que llevan datos del pago. El resto de las alertas arma su texto en el
// servicio donde ocurre el evento, con `fechaDeAlerta` para cualquier fecha.

/**
 * B-81: la ÚNICA forma de escribir una fecha en el texto de una alerta: `dd/mm/aaaa`, con día y mes de
 * dos dígitos. Recibe una fecha de día (`@db.Date` o `hoyEnBogota`: medianoche UTC del día de Bogotá) y
 * lee sus partes en UTC, así que el día no se corre por la zona horaria.
 */
export function fechaDeAlerta(dia: Date): string {
  const dd = String(dia.getUTCDate()).padStart(2, '0');
  const mm = String(dia.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${dia.getUTCFullYear()}`;
}

const MOTIVO_HUMANO: Record<MotivoRechazoPago, string> = {
  [MotivoRechazoPago.MONTO_NO_COINCIDE]: 'el monto no coincide',
  [MotivoRechazoPago.PAGO_NO_VISIBLE]: 'no se ve el pago en el comprobante',
  [MotivoRechazoPago.COMPROBANTE_ILEGIBLE]: 'el comprobante es ilegible',
  [MotivoRechazoPago.OTRO]: 'otro motivo',
  [MotivoRechazoPago.EFECTIVO_NO_RECIBIDO]:
    'quien te arrienda dice que no recibió el efectivo',
};

const MOTIVO_ANULACION_HUMANO: Record<MotivoAnulacionPago, string> = {
  [MotivoAnulacionPago.VALOR_EQUIVOCADO]: 'el valor estaba equivocado',
  [MotivoAnulacionPago.MES_EQUIVOCADO]: 'el mes estaba equivocado',
  [MotivoAnulacionPago.PAGO_REPETIDO]: 'el pago estaba repetido',
  [MotivoAnulacionPago.NO_SE_RECIBIO]: 'la plata no se recibió',
  [MotivoAnulacionPago.OTRO]: 'otro motivo',
};

/** Mes y año del período en español (`abril de 2031`); el período es un día calendario en UTC. */
export function mesDePeriodo(periodo: Date): string {
  return periodo.toLocaleDateString('es-CO', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function textoPagoAprobado(periodo: Date): string {
  return `Tu pago de ${mesDePeriodo(periodo)} fue aprobado.`;
}

/**
 * Rechazo del pago: sin motivo, el texto genérico; con motivo, lo dice en lenguaje humano; el mensaje
 * del arrendador (hasta 200 caracteres) se agrega tal cual, sin recortarlo ni escaparlo.
 */
export function textoPagoRechazado(
  periodo: Date,
  motivo: MotivoRechazoPago | null,
  mensaje: string | null,
): string {
  const base = `Tu pago de ${mesDePeriodo(periodo)} fue rechazado`;
  const conMotivo = motivo ? `${base}: ${MOTIVO_HUMANO[motivo]}.` : `${base}.`;
  return mensaje
    ? `${conMotivo} Mensaje del arrendador: ${mensaje}`
    : conMotivo;
}

/** El arrendador anotó un pago: el inquilino puede decir si está bien. */
export function textoPagoAnotado(periodo: Date): string {
  return `Quien te arrienda anotó tu pago de ${mesDePeriodo(periodo)}. Revísalo y di si está bien.`;
}

/** Pago anulado; `puedeResponder` si el inquilino no lo había puesto ya en duda. */
export function textoPagoAnulado(
  periodo: Date,
  motivo: MotivoAnulacionPago,
  mensaje: string | null,
  puedeResponder: boolean,
): string {
  return [
    `Tu pago de ${mesDePeriodo(periodo)} fue anulado: ${MOTIVO_ANULACION_HUMANO[motivo]}.`,
    ...(mensaje ? [`Mensaje del arrendador: ${mensaje}`] : []),
    ...(puedeResponder
      ? ['Si no estás de acuerdo, puedes decirlo en el pago.']
      : []),
  ].join(' ');
}
