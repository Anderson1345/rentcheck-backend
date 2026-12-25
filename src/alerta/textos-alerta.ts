import type { ConceptoPago } from '@prisma/client';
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

/** Lo que hace falta para nombrar un pago en un aviso. */
export interface PagoQueSeNombra {
  periodo: Date;
  concepto: ConceptoPago;
}

const SIN_MES: Record<Exclude<ConceptoPago, 'CANON'>, string> = {
  SALDO_ANTERIOR: 'el abono al saldo de antes',
  ARREGLO: 'el pago de un arreglo',
  CUOTA_ACUERDO: 'el pago de una cuota del acuerdo',
};

/** `el pago de abril de 2031`, o `el abono al saldo de antes` si no paga un mes. */
export function elPago({ periodo, concepto }: PagoQueSeNombra): string {
  return concepto === 'CANON'
    ? `el pago de ${mesDePeriodo(periodo)}`
    : SIN_MES[concepto];
}

export function tuPago(pago: PagoQueSeNombra): string {
  return elPago(pago).replace(/^el /, 'tu ');
}

function empezando(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Para quien arrienda. Sin el nombre de la unidad: lo escribe una persona y puede llevar el de alguien. */
export function textoPagoReportado(pago: PagoQueSeNombra): string {
  return `Reportaron ${elPago(pago)}. Revísalo y responde.`;
}

export function textoPagoAprobado(pago: PagoQueSeNombra): string {
  return `${empezando(tuPago(pago))} fue aprobado.`;
}

/**
 * Rechazo del pago: sin motivo, el texto genérico; con motivo, lo dice en lenguaje humano; el mensaje
 * del arrendador (hasta 200 caracteres) se agrega tal cual, sin recortarlo ni escaparlo.
 */
export function textoPagoRechazado(
  pago: PagoQueSeNombra,
  motivo: MotivoRechazoPago | null,
  mensaje: string | null,
): string {
  const base = `${empezando(tuPago(pago))} fue rechazado`;
  const conMotivo = motivo ? `${base}: ${MOTIVO_HUMANO[motivo]}.` : `${base}.`;
  return mensaje
    ? `${conMotivo} Mensaje del arrendador: ${mensaje}`
    : conMotivo;
}

/** El arrendador anotó un pago: el inquilino puede decir si está bien. */
export function textoPagoAnotado(pago: PagoQueSeNombra): string {
  return `Quien te arrienda anotó ${tuPago(pago)}. Revísalo y di si está bien.`;
}

/** Pago anulado; `puedeResponder` si el inquilino no lo había puesto ya en duda. */
export function textoPagoAnulado(
  pago: PagoQueSeNombra,
  motivo: MotivoAnulacionPago,
  mensaje: string | null,
  puedeResponder: boolean,
): string {
  return [
    `${empezando(tuPago(pago))} fue anulado: ${MOTIVO_ANULACION_HUMANO[motivo]}.`,
    ...(mensaje ? [`Mensaje del arrendador: ${mensaje}`] : []),
    ...(puedeResponder
      ? ['Si no estás de acuerdo, puedes decirlo en el pago.']
      : []),
  ].join(' ');
}
