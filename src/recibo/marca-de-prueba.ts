import { ANCHO, MARGEN } from './pdf-comun';

/** Lo que se lee de lado a lado en todo lo que salga de un pago de prueba (BK4 J6, R25). */
export const PAGO_DE_PRUEBA = 'PAGO DE PRUEBA';
export const CON_PAGOS_DE_PRUEBA = 'CON PAGOS DE PRUEBA';
export const NO_ENTRO_PLATA =
  'No entró plata de verdad. Este documento no sirve para demostrar un pago.';
export const PARTE_ES_DE_PRUEBA =
  'Parte de lo que aquí sale como pagado se pagó con pagos de prueba: no entró plata de verdad. Este documento no sirve para demostrar que se pagó.';

const ROJO = '#991b1b';

/** Una franja roja de borde a borde de la hoja, con el texto de margen a margen. Devuelve la y que sigue. */
export function franjaDePrueba(
  doc: PDFKit.PDFDocument,
  y: number,
  texto: string,
  nota: string,
): number {
  doc.font('Helvetica-Bold').fontSize(10);
  const tamano = Math.floor((10 * ANCHO) / doc.widthOfString(texto));
  const alto = tamano + 14;
  doc.rect(0, y, doc.page.width, alto).fill(ROJO);
  doc
    .font('Helvetica-Bold')
    .fontSize(tamano)
    .fillColor('#ffffff')
    .text(texto, MARGEN, y + 10, {
      width: ANCHO + 2,
      align: 'center',
      lineBreak: false,
    });
  doc.font('Helvetica-Bold').fontSize(10).fillColor(ROJO);
  const despues = y + alto + 8;
  doc.text(nota, MARGEN, despues, { width: ANCHO });
  return despues + doc.heightOfString(nota, { width: ANCHO }) + 12;
}

/** Para las páginas públicas. Va con `ESTILO_DE_PRUEBA`. */
export const avisoDePruebaHtml = (texto: string, nota: string): string =>
  `<p class="prueba">${texto}</p>
<p class="nota-prueba">${nota}</p>`;
export const ESTILO_DE_PRUEBA = `
.prueba{margin:0 -24px 12px;padding:14px 8px;background:#991b1b;color:#fff;font-size:30px;line-height:1.1;font-weight:800;text-align:center}
.nota-prueba{color:#991b1b;font-weight:700}`;
