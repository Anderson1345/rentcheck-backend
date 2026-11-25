/** Tarea de IA del lector: separa la caché, las cuotas y las respuestas del canal falso. */
export const TAREA_LEER_COMPROBANTE = 'leer-comprobante';

/** La visión no lee PDF: solo fotos. */
export const TIPOS_ARCHIVO_LECTURA_COMPROBANTE: string[] = [
  'image/jpeg',
  'image/png',
];

/** 6 MB de archivo (unos 8 MB en base64). La app comprime a ~0,5 MB antes de mandar. */
export const TAMANO_MAXIMO_LECTURA_COMPROBANTE = 6 * 1024 * 1024;

/** Una imagen de 2.048 tokens con un modelo de 27B puede pasar de los 10 s globales. */
export const TIEMPO_MAXIMO_LECTURA_MS = 20_000;

export const MENSAJE_SOLO_FOTOS = 'Adjunta una foto, no un PDF.';
export const MENSAJE_TIPO_NO_PERMITIDO =
  'Tipo de archivo no permitido. Solo se aceptan fotos JPEG o PNG.';
