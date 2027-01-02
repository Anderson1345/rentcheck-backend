import {
  fechaLarga,
  fechaLargaBogota,
  mesYAnio,
} from '../recibo/formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  linea,
  MARGEN,
} from '../recibo/pdf-comun';
import { crearPdfConFotos, fotosEnDosColumnas } from '../recibo/pdf-con-fotos';
import { CON_PAGOS_DE_PRUEBA, franjaDePrueba } from '../recibo/marca-de-prueba';
import {
  type Cosa,
  HAY_DE_PRUEBA,
  type Rango,
  type SeccionLeida,
} from './leer-expediente';
import { TITULO_DE_SECCION } from './secciones';

export const LO_QUE_ES_EL_EXPEDIENTE =
  'Este es un resumen de lo que está guardado en RentCheck. No reemplaza los documentos originales ni la ayuda de un abogado, y RentCheck no asegura cómo lo valore un juez. Donde hay dos versiones, van las dos y no se dice quién tiene la razón.';
export const NADA_GUARDADO = 'No hay nada guardado en esta sección.';

export interface DatosDelExpediente {
  unidad: string;
  direccion: string;
  arrendador_nombre: string;
  /** El que quedó en el contrato. */
  inquilino_nombre: string;
  /** «cédula de extranjería n.º 345678». Sin él, solo el nombre. */
  arrendador_documento?: string | null;
  inquilino_documento?: string | null;
  /** «Quien arrienda» o «Quien vive ahí». */
  lo_pidio: string;
  hecho_en: Date;
  rango: Rango;
  secciones: SeccionLeida[];
}

const ALTO_RENGLON_INDICE = 20;
const cuantas = (n: number, una: string, varias: string) =>
  `${n} ${n === 1 ? una : varias}`;

export function textoDelRango({ desde, hasta }: Rango): string {
  if (!desde && !hasta) return 'Todo lo guardado hasta hoy';
  if (!hasta) return `Desde ${mesYAnio(desde!)}`;
  if (!desde) return `Hasta ${mesYAnio(hasta)}`;
  return `De ${mesYAnio(desde)} a ${mesYAnio(hasta)}`;
}

const fotosDe = ({ cosas }: SeccionLeida) =>
  cosas.reduce((n, c) => n + (c.fotos?.length ?? 0), 0);

export const contar = (seccion: SeccionLeida) => ({
  cantidad: seccion.cosas.length,
  fotos: fotosDe(seccion),
  archivos: seccion.archivos.length,
});

/** Una página trae unos 40 renglones o 6 fotos, y la primera es el resumen. */
export function paginasAproximadas(secciones: SeccionLeida[]): number {
  const renglones = secciones
    .flatMap((s) => [...s.intro, ...s.cosas.flatMap(textosDe), '', '', ''])
    .reduce((n, texto) => n + Math.max(1, Math.ceil(texto.length / 95)), 0);
  const fotos = secciones.reduce((n, s) => n + fotosDe(s), 0);
  return 1 + Math.max(1, Math.ceil(renglones / 40 + fotos / 6));
}

const textosDe = (c: Cosa) => [
  c.texto,
  `${fechaLarga(c.dia)} ${c.nota ?? ''}`,
  ...(c.lineas ?? []),
];

/**
 * El expediente, por flujo. Las fotos se bajan de a una y salen enseguida; lo que se queda en memoria hasta el final es
 * solo el texto de las páginas, para poder escribir en qué página quedó cada sección.
 */
export function pdfDelExpediente(
  datos: DatosDelExpediente,
  descargar: (ruta: string) => Promise<Buffer>,
): PDFKit.PDFDocument {
  return crearPdfConFotos(
    {
      titulo: 'Expediente del arriendo',
      asunto: 'Resumen de lo guardado en RentCheck',
      paginasAlFinal: true,
    },
    async (doc) => {
      const yDelIndice = portada(doc, datos);
      const paginas: number[] = [];
      doc.addPage();
      for (const seccion of datos.secciones) {
        if (paginas.length > 0) doc.moveDown(1.6);
        espacio(doc, 130);
        paginas.push(doc.bufferedPageRange().count);
        await dibujarSeccion(doc, seccion, descargar);
      }
      indice(doc, datos.secciones, paginas, yDelIndice);
      numerar(doc);
    },
  );
}

/** Página nueva si no caben `alto` puntos. */
function espacio(doc: PDFKit.PDFDocument, alto: number): void {
  if (doc.y > doc.page.height - MARGEN - alto) doc.addPage();
}

function escribir(
  doc: PDFKit.PDFDocument,
  texto: string,
  { tamano = 10, color = COLOR_TEXTO, sangria = 0, negrita = false } = {},
): void {
  doc
    .font(negrita ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(tamano)
    .fillColor(color)
    .text(texto, MARGEN + sangria, doc.y, { width: ANCHO - sangria });
}

/** Devuelve dónde empieza el índice, que se escribe al final. */
function portada(doc: PDFKit.PDFDocument, datos: DatosDelExpediente): number {
  doc.y = MARGEN;
  escribir(doc, 'RentCheck', { color: COLOR_SECUNDARIO });
  escribir(doc, 'Expediente del arriendo', { tamano: 20, negrita: true });
  doc.moveDown(0.4);
  escribir(doc, `${datos.unidad}, ${datos.direccion}`, { tamano: 12 });
  doc.moveDown(0.6);
  const quien = (nombre: string, documento?: string | null) =>
    documento ? `${nombre}, ${documento}` : nombre;
  escribir(
    doc,
    `Quien arrienda: ${quien(datos.arrendador_nombre, datos.arrendador_documento)}`,
  );
  escribir(
    doc,
    `Quien vive ahí: ${quien(datos.inquilino_nombre, datos.inquilino_documento)}`,
  );
  escribir(doc, `Qué meses: ${textoDelRango(datos.rango)}`);
  escribir(
    doc,
    `Lo pidió ${datos.lo_pidio.toLowerCase()} el ${fechaLargaBogota(datos.hecho_en)}. Trae lo que esa persona puede ver en la app.`,
  );
  if (datos.secciones.some((s) => s.intro.includes(HAY_DE_PRUEBA))) {
    doc.y = franjaDePrueba(doc, doc.y + 8, CON_PAGOS_DE_PRUEBA, HAY_DE_PRUEBA);
  }
  doc.moveDown(0.8);
  escribir(doc, LO_QUE_ES_EL_EXPEDIENTE, {
    tamano: 9.5,
    color: COLOR_SECUNDARIO,
  });
  doc.moveDown(1.4);
  escribir(doc, 'Qué trae', { tamano: 13, negrita: true });
  doc.moveDown(0.5);
  return doc.y;
}

function indice(
  doc: PDFKit.PDFDocument,
  secciones: SeccionLeida[],
  paginas: number[],
  y: number,
): void {
  doc.switchToPage(0);
  secciones.forEach((seccion, i) => {
    const renglon = y + i * ALTO_RENGLON_INDICE;
    const { cantidad, fotos } = contar(seccion);
    const detalle =
      cantidad === 0
        ? 'nada guardado'
        : `${cuantas(cantidad, 'registro', 'registros')}${fotos > 0 ? `, ${cuantas(fotos, 'foto', 'fotos')}` : ''}`;
    doc
      .font('Helvetica')
      .fontSize(10.5)
      .fillColor(COLOR_TEXTO)
      .text(
        `${TITULO_DE_SECCION[seccion.seccion]}: ${detalle}`,
        MARGEN,
        renglon,
        { width: ANCHO - 90, lineBreak: false },
      )
      .text(`página ${paginas[i]}`, MARGEN + ANCHO - 90, renglon, {
        width: 90,
        align: 'right',
        lineBreak: false,
      });
    linea(doc, renglon + 15);
  });
}

function numerar(doc: PDFKit.PDFDocument): void {
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i += 1) {
    doc.switchToPage(i);
    // El pie va en el margen: sin quitarlo, pdfkit abriría otra página.
    doc.page.margins.bottom = 0;
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLOR_SECUNDARIO)
      .text(`Página ${i + 1} de ${count}`, MARGEN, doc.page.height - 36, {
        width: ANCHO,
        align: 'center',
        lineBreak: false,
      });
  }
}

async function dibujarSeccion(
  doc: PDFKit.PDFDocument,
  { seccion, intro, cosas }: SeccionLeida,
  descargar: (ruta: string) => Promise<Buffer>,
): Promise<void> {
  escribir(doc, TITULO_DE_SECCION[seccion], { tamano: 15, negrita: true });
  linea(doc, doc.y + 3);
  doc.moveDown(0.7);
  for (const texto of intro) escribir(doc, texto);
  if (intro.length > 0) doc.moveDown(0.6);
  if (cosas.length === 0) {
    escribir(doc, NADA_GUARDADO, { color: COLOR_SECUNDARIO });
    return;
  }
  for (const cosa of cosas) {
    espacio(doc, 40);
    escribir(doc, fechaLarga(cosa.dia), {
      tamano: 8.5,
      color: COLOR_SECUNDARIO,
    });
    escribir(doc, cosa.texto);
    for (const texto of cosa.lineas ?? []) {
      escribir(doc, texto, { tamano: 9.5, sangria: 12 });
    }
    if (cosa.nota) {
      escribir(doc, cosa.nota, { tamano: 8, color: COLOR_SECUNDARIO });
    }
    doc.moveDown(0.6);
    if (cosa.fotos?.length) {
      await fotosEnDosColumnas(
        doc,
        cosa.fotos.map(({ ruta, ...foto }) => ({
          ...foto,
          leer: ruta ? () => descargar(ruta) : null,
        })),
      );
    }
  }
}
