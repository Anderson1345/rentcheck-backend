import { type ConceptoPago, MotivoPorAclarar } from '@prisma/client';
import { elPago } from '../alerta/textos-alerta';

export const NO_ENTRA_PLATA =
  'Es una demostración: el pago es de prueba y no entra plata de verdad.';

/** Lo que se le explica a quien arrienda donde lo enciende. */
export const EXPLICACION_PARA_QUIEN_ARRIENDA =
  'El pago en línea es una demostración. Si lo enciendes, quien vive en tus lugares puede hacer pagos de prueba: cuentan en la cuenta del arriendo como cualquier pago, pero a ti no te entra plata de verdad. Enciéndelo solo para ver cómo funciona. Puedes apagarlo cuando quieras.';

const POR_QUE: Record<MotivoPorAclarar, string> = {
  YA_ESTABA_PAGADO: 'eso ya estaba pagado',
  CAMBIO_LO_QUE_FALTA: 'cambió lo que faltaba por pagar',
  CONTRATO_NO_SIGUE: 'el arriendo ya no sigue',
  OTRO: 'algo cambió mientras se hacía',
  DEVUELTO_CON_PAZ_Y_SALVO:
    'lo devolvieron después de que se dio un paz y salvo',
};

interface QuePaga {
  concepto: ConceptoPago;
  periodo: Date;
}

export const porQuePorAclarar = (motivo: MotivoPorAclarar): string =>
  motivo === MotivoPorAclarar.DEVUELTO_CON_PAZ_Y_SALVO
    ? `El pago sigue contando: ${POR_QUE[motivo]}. Háblenlo entre ustedes. No entró plata de verdad.`
    : `No cuenta en la cuenta del arriendo: ${POR_QUE[motivo]}. Háblenlo entre ustedes. No entró plata de verdad.`;

/** `el pago de prueba de abril de 2031`. */
const elDePrueba = (pago: QuePaga) =>
  elPago(pago).replace(/^el (pago|abono)/, 'el $1 de prueba');

export const textoAprobado = (pago: QuePaga) =>
  `Se aprobó en línea ${elDePrueba(pago)} ({unidad}). Es una prueba: no entró plata de verdad.`;
export const textoPorAclarar = (pago: QuePaga, motivo: MotivoPorAclarar) =>
  `Quedó por aclarar ${elDePrueba(pago)} ({unidad}): ${POR_QUE[motivo]}. No entró plata de verdad.`;
export const textoDevuelto = (pago: QuePaga) =>
  `Se devolvió ${elDePrueba(pago)} ({unidad}) y quedó anulado. Mira cómo quedó la cuenta.`;
