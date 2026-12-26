import PDFDocument from 'pdfkit';
import { dibujarQr, LADO_QR } from '../../recibo/pdf-comun';

const HOJA = { ancho: 612, alto: 792 }; // Carta
const MARGEN = 40;
const ANCHO = HOJA.ancho - 2 * MARGEN;
const LADO_DEL_QR = 330;
const NEGRO = '#000000';

export interface DatosDelLetrero {
  /** «Apartamento de 2 habitaciones». */
  que: string;
  precio: { valor: string; incluye: string } | null;
  /** La página del anuncio. */
  url: string;
}

/**
 * El letrero para la ventana o la portería (BK3 H3): una hoja carta, solo negro sobre blanco. No recibe celular, nombre ni
 * dirección, así que no los puede mostrar.
 */
export function pdfLetrero({
  que,
  precio,
  url,
}: DatosDelLetrero): PDFKit.PDFDocument {
  const doc = new PDFDocument({
    size: 'LETTER',
    margin: MARGEN,
    info: { Title: 'Se arrienda', Author: 'RentCheck', Subject: que },
  });
  doc.fillColor(NEGRO);

  /** Una línea tan grande como quepa a lo ancho. Devuelve dónde sigue. */
  const linea = (texto: string, y: number, tamano: number, negrita = true) => {
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamano);
    const ancho = doc.widthOfString(texto);
    const real = ancho > ANCHO ? Math.floor((tamano * ANCHO) / ancho) : tamano;
    doc.fontSize(real).text(texto, MARGEN, y, {
      width: ANCHO,
      align: 'center',
      lineBreak: false,
    });
    return y + doc.currentLineHeight();
  };

  let y = linea('SE ARRIENDA', MARGEN, 84);
  y = linea(que, y + 4, 36);
  if (precio) {
    y = linea(precio.valor, y + 12, 60);
    y = linea(`al mes ${precio.incluye}`.trim(), y, 20, false);
  }

  const pie = HOJA.alto - MARGEN - 60;
  const lado = LADO_DEL_QR;
  const arriba = y + Math.max(0, (pie - y - lado) / 2);
  doc
    .save()
    .translate((HOJA.ancho - lado) / 2, arriba)
    .scale(lado / LADO_QR);
  dibujarQr(doc, url, 0, 0);
  doc.restore().fillColor(NEGRO);

  linea('Escanéalo para ver fotos y preguntar', pie, 28);
  linea('RentCheck', pie + 38, 14, false);
  doc.end();
  return doc;
}
