import PDFDocument from 'pdfkit';
import { matrizQr, ZONA_SILENCIO_MODULOS } from './qr.util';

// Piezas del diseño compartidas por los PDF que emite RentCheck (recibo y paz y salvo): A4, una página,
// textos que se ajustan al ancho y un QR dibujado con rectángulos (sin imágenes).

export const MARGEN = 56;
const ANCHO_PAGINA = 595.28; // A4
export const ANCHO = ANCHO_PAGINA - 2 * MARGEN;
export const LADO_QR = 140;
export const COLOR_TEXTO = '#111827';
export const COLOR_SECUNDARIO = '#6b7280';
export const COLOR_ANULADO = '#b91c1c';
const COLOR_LINEA = '#d1d5db';

export interface InfoPdf {
  titulo: string;
  asunto: string;
  /** Guarda el texto de las páginas hasta el final, para volver a ellas (índice y numeración). Las fotos no esperan. */
  paginasAlFinal?: boolean;
}

export const nuevoPdf = (info: InfoPdf) =>
  new PDFDocument({
    size: 'A4',
    margin: MARGEN,
    bufferPages: info.paginasAlFinal ?? false,
    info: { Title: info.titulo, Author: 'RentCheck', Subject: info.asunto },
  });

/** Crea el documento A4, deja que `dibujar` lo llene y devuelve el PDF completo en un buffer. */
export function generarPdf(
  info: { titulo: string; asunto: string },
  dibujar: (doc: PDFKit.PDFDocument) => void,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const documento = nuevoPdf(info);
    const fragmentos: Buffer[] = [];
    documento.on('data', (fragmento: Buffer) => fragmentos.push(fragmento));
    documento.on('end', () => resolve(Buffer.concat(fragmentos)));
    documento.on('error', reject);

    try {
      dibujar(documento);
      documento.end();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Como `generarPdf`, pero sale por flujo a medida que se escribe y puede tener varias páginas. */
export function crearPdfPorFlujo(
  info: { titulo: string; asunto: string },
  dibujar: (doc: PDFKit.PDFDocument) => void,
): PDFKit.PDFDocument {
  const documento = nuevoPdf(info);
  dibujar(documento);
  documento.end();
  return documento;
}

export function linea(doc: PDFKit.PDFDocument, y: number): void {
  doc
    .moveTo(MARGEN, y)
    .lineTo(MARGEN + ANCHO, y)
    .lineWidth(0.7)
    .strokeColor(COLOR_LINEA)
    .stroke();
}

/** Una fila "etiqueta / valor"; devuelve la y de la fila siguiente. */
export function fila(
  doc: PDFKit.PDFDocument,
  y: number,
  etiqueta: string,
  valor: string,
  destacada = false,
): number {
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(COLOR_SECUNDARIO)
    .text(etiqueta, MARGEN, y, { width: ANCHO, lineBreak: false });
  doc
    .font(destacada ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(destacada ? 20 : 12)
    .fillColor(COLOR_TEXTO);
  const alto = doc.heightOfString(valor, { width: ANCHO });
  doc.text(valor, MARGEN, y + 12, { width: ANCHO });
  return y + 12 + alto + 10;
}

/**
 * QR de `LADO_QR` puntos de lado: fondo blanco con zona de silencio de 4 módulos y módulos negros
 * (contraste máximo), un rectángulo por módulo oscuro y un único relleno.
 */
export function dibujarQr(
  doc: PDFKit.PDFDocument,
  texto: string,
  x: number,
  y: number,
): void {
  const matriz = matrizQr(texto);
  const modulos = matriz.length + 2 * ZONA_SILENCIO_MODULOS;
  const lado = LADO_QR / modulos;
  doc.rect(x, y, LADO_QR, LADO_QR).fill('#ffffff');
  matriz.forEach((filaDeModulos, f) =>
    filaDeModulos.forEach((oscuro, c) => {
      if (oscuro) {
        doc.rect(
          x + (ZONA_SILENCIO_MODULOS + c) * lado,
          y + (ZONA_SILENCIO_MODULOS + f) * lado,
          lado + 0.1,
          lado + 0.1,
        );
      }
    }),
  );
  doc.fill('#000000');
}
