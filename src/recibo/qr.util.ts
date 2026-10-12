import qrcode from 'qrcode-generator';

/** Margen claro alrededor del QR, en módulos (el estándar pide 4). */
export const ZONA_SILENCIO_MODULOS = 4;

/**
 * Matriz del código QR de un texto (true = módulo oscuro): versión mínima que cabe, corrección de
 * errores M y modo de bytes. Se dibuja con rectángulos en el PDF, sin imágenes.
 */
export function matrizQr(texto: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(texto, 'Byte');
  qr.make();
  const lado = qr.getModuleCount();
  return Array.from({ length: lado }, (_, fila) =>
    Array.from({ length: lado }, (_, columna) => qr.isDark(fila, columna)),
  );
}
