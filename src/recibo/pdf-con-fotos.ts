import { setTimeout as esperar } from 'node:timers/promises';
import { promisify } from 'node:util';
import { inflate } from 'node:zlib';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  MARGEN,
  nuevoPdf,
} from './pdf-comun';

/** Lo ya escrito que puede esperar a que la red se lo lleve antes de bajar otra foto. */
const MAXIMO_EN_ESPERA = 2 * 1024 * 1024;
/** Un PNG con transparencia se descomprime entero: uno de más de 4 megapíxeles no se incluye. */
const MAXIMO_PNG_ABIERTO = 17 * 1024 * 1024;
const ENTRE_COLUMNAS = 16;
const ANCHO_FOTO = (ANCHO - ENTRE_COLUMNAS) / 2;
const ALTO_FOTO = 170;

const descomprimir = promisify<Buffer, { maxOutputLength: number }, unknown>(
  inflate,
);

/**
 * PDF por flujo con fotos: `dibujar` puede esperar (bajar un archivo) y nunca hay más de una foto en memoria. Si quien
 * lo pidió cierra la conexión, no se baja nada más.
 */
export function crearPdfConFotos(
  info: { titulo: string; asunto: string },
  dibujar: (doc: PDFKit.PDFDocument) => Promise<void>,
): PDFKit.PDFDocument {
  const doc = nuevoPdf(info);
  dibujar(doc).then(
    () => {
      if (!sinLector(doc)) doc.end();
    },
    (error: unknown) => {
      cortar(doc, error);
    },
  );
  return doc;
}

const flujo = (doc: PDFKit.PDFDocument) =>
  doc as unknown as import('node:stream').Readable;
const sinLector = (doc: PDFKit.PDFDocument) => flujo(doc).destroyed;
const cortar = (doc: PDFKit.PDFDocument, error: unknown) =>
  flujo(doc).destroy(error instanceof Error ? error : new Error('PDF'));

export interface FotoParaPdf {
  /** En negrita, debajo de la foto. */
  titulo: string;
  detalle: string;
  /** null si no tiene archivo. */
  leer: (() => Promise<Buffer>) | null;
}

/** Las fotos de a dos por fila, cada una con su texto. Una que no se puede abrir lo dice y las demás siguen. */
export async function fotosEnDosColumnas(
  doc: PDFKit.PDFDocument,
  fotos: FotoParaPdf[],
): Promise<void> {
  for (let i = 0; i < fotos.length; i += 2) {
    const fila = fotos.slice(i, i + 2);
    const alto =
      ALTO_FOTO + 6 + Math.max(...fila.map((f) => altoTexto(doc, f)));
    if (doc.y + alto > doc.page.height - MARGEN) doc.addPage();
    const y = doc.y;
    for (const [columna, foto] of fila.entries()) {
      if (sinLector(doc)) return;
      const x = MARGEN + columna * (ANCHO_FOTO + ENTRE_COLUMNAS);
      await ponerFoto(doc, foto.leer, x, y);
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor(COLOR_TEXTO)
        .text(foto.titulo, x, y + ALTO_FOTO + 6, { width: ANCHO_FOTO })
        .font('Helvetica')
        .fillColor(COLOR_SECUNDARIO)
        .text(foto.detalle, { width: ANCHO_FOTO });
    }
    doc.x = MARGEN;
    doc.y = y + alto + 12;
  }
}

function altoTexto(doc: PDFKit.PDFDocument, foto: FotoParaPdf): number {
  const alto = (fuente: string, texto: string) =>
    doc.font(fuente).fontSize(9).heightOfString(texto, { width: ANCHO_FOTO });
  return alto('Helvetica-Bold', foto.titulo) + alto('Helvetica', foto.detalle);
}

async function ponerFoto(
  doc: PDFKit.PDFDocument,
  leer: FotoParaPdf['leer'],
  x: number,
  y: number,
): Promise<void> {
  const imagen = leer ? await abrir(doc, leer) : null;
  if (!imagen) {
    doc
      .rect(x, y, ANCHO_FOTO, ALTO_FOTO)
      .strokeColor(COLOR_SECUNDARIO)
      .stroke()
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLOR_SECUNDARIO)
      .text('Esta foto no se pudo incluir. Ábrela en la app.', x + 10, y + 78, {
        width: ANCHO_FOTO - 20,
        align: 'center',
      });
    return;
  }
  doc.image(imagen as unknown as string, x, y, {
    fit: [ANCHO_FOTO, ALTO_FOTO],
    align: 'center',
    valign: 'center',
  });
  // Un PNG con transparencia termina de escribirse después; mientras tanto ocupa memoria.
  while (!sinLector(doc) && (imagen.imgData || enEspera(doc)))
    await esperar(10);
}

const enEspera = (doc: PDFKit.PDFDocument) =>
  flujo(doc).readableLength > MAXIMO_EN_ESPERA;

/** Lo que pdfkit devuelve al abrir una imagen; `image` e `imgData` solo en un PNG, hasta que termina de escribirlo. */
interface ImagenAbierta {
  image?: {
    imgData: Buffer;
    hasAlphaChannel: boolean;
    interlaceMethod: number;
    transparency: { indexed?: unknown };
  };
  imgData?: Buffer | null;
}

async function abrir(
  doc: PDFKit.PDFDocument,
  leer: () => Promise<Buffer>,
): Promise<ImagenAbierta | null> {
  try {
    const imagen = (
      doc as unknown as { openImage(b: Buffer): ImagenAbierta }
    ).openImage(await leer());
    const png = imagen.image;
    if (
      png &&
      (png.hasAlphaChannel ||
        png.interlaceMethod === 1 ||
        png.transparency.indexed)
    ) {
      // pdfkit lo descomprime por su cuenta y, si está dañado, tumba el proceso: se prueba antes aquí.
      await descomprimir(png.imgData, { maxOutputLength: MAXIMO_PNG_ABIERTO });
    }
    return imagen;
  } catch {
    return null;
  }
}
