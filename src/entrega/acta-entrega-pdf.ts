import { EstadoActaEntrega, Momento } from '@prisma/client';
import { fechaLargaBogota } from '../recibo/formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  fila,
  MARGEN,
} from '../recibo/pdf-comun';
import {
  crearPdfConFotos,
  type FotoParaPdf,
  fotosEnDosColumnas,
} from '../recibo/pdf-con-fotos';
import type { ResumenActaDto } from './dto/entrega.dto';
import { comentarioDe, type FotoLeida } from './vista-entrega';

interface ActaParaPdf extends ResumenActaDto {
  huella: string | null;
  fotos: FotoLeida[];
  fotos_inquilino: FotoLeida[];
  notas: { texto: string }[];
}

interface DeQuienes {
  inquilino_nombre: string;
  unidad: {
    nombre: string;
    inmueble: { direccion: string; arrendador: { nombre: string } };
  };
}

const TITULO: Record<Momento, string> = {
  ENTREGA: 'Acta de entrega',
  DEVOLUCION: 'Acta de devolución',
};

/** El acta tal como se envió y cómo se respondió. No dice si algo está bien ni quién tiene que arreglarlo. */
export function pdfDelActa(
  acta: ActaParaPdf,
  { inquilino_nombre, unidad }: DeQuienes,
  descargar: (ruta: string) => Promise<Buffer>,
): PDFKit.PDFDocument {
  const titulo = TITULO[acta.momento];
  const paraPdf = (foto: FotoLeida, detalle: string): FotoParaPdf => {
    const { foto_ruta } = foto;
    return {
      titulo: foto.zona,
      detalle: `${foto.tomada_en ? `Tomada el ${fechaLargaBogota(foto.tomada_en)}. ` : ''}Agregada el ${fechaLargaBogota(foto.creado_en)}.\n${detalle}`,
      leer: foto_ruta ? () => descargar(foto_ruta) : null,
    };
  };
  return crearPdfConFotos({ titulo, asunto: titulo }, async (doc) => {
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor(COLOR_SECUNDARIO)
      .text('RentCheck', MARGEN, MARGEN, { width: ANCHO })
      .font('Helvetica-Bold')
      .fontSize(18)
      .fillColor(COLOR_TEXTO)
      .text(titulo)
      .font('Helvetica')
      .fontSize(11)
      .text(`${unidad.nombre}, ${unidad.inmueble.direccion}`)
      .moveDown(0.8);
    let y = doc.y;
    const dato = (etiqueta: string, valor: string | null) => {
      if (!valor) return;
      if (y > doc.page.height - MARGEN - 60) {
        doc.addPage();
        y = MARGEN;
      }
      y = fila(doc, y, etiqueta, valor);
    };
    dato('Quien arrienda', unidad.inmueble.arrendador.nombre);
    dato('Quien vive ahí', inquilino_nombre);
    dato(
      'Enviada',
      `Versión ${acta.version}, el ${fechaLargaBogota(acta.enviada_en ?? acta.creada_en)}`,
    );
    dato('Respuesta', respuestaDe(acta));
    dato(
      'Juegos de llaves',
      acta.juegos_de_llaves === null ? null : String(acta.juegos_de_llaves),
    );
    dato('Lectura del agua', acta.lectura_agua);
    dato('Lectura de la luz', acta.lectura_luz);
    dato('Lectura del gas', acta.lectura_gas);
    dato('Observación de quien arrienda', acta.observacion);
    acta.notas.forEach((n) => dato('Nota de quien vive ahí', n.texto));
    doc.x = MARGEN;
    doc.y = y + 6;

    const apartado = (texto: string) => {
      if (doc.y > doc.page.height - MARGEN - 260) doc.addPage();
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor(COLOR_TEXTO)
        .text(texto, MARGEN)
        .moveDown(0.4);
    };
    apartado(`Fotos que se enviaron: ${acta.fotos.length}`);
    await fotosEnDosColumnas(
      doc,
      acta.fotos.map((foto) =>
        paraPdf(
          foto,
          comentarioDe(
            acta.estado,
            foto.notas.filter((n) => n.acta_id === acta.id),
          ) ?? 'Sin respuesta todavía',
        ),
      ),
    );
    if (acta.fotos_inquilino.length > 0) {
      apartado(`Fotos de quien vive ahí: ${acta.fotos_inquilino.length}`);
      await fotosEnDosColumnas(
        doc,
        acta.fotos_inquilino.map((foto) =>
          paraPdf(foto, 'La agregó quien vive ahí.'),
        ),
      );
    }
    if (doc.y > doc.page.height - MARGEN - 50) doc.addPage();
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(COLOR_SECUNDARIO)
      .text(
        `«Sin comentarios» quiere decir que no se anotó nada sobre esa foto.\nHuella de lo que se envió: ${acta.huella ?? ''}`,
        MARGEN,
        doc.y + 8,
        { width: ANCHO },
      );
  });
}

function respuestaDe({ estado, respondida_en }: ActaParaPdf): string {
  if (!respondida_en) {
    return 'Quien vive ahí todavía no ha respondido. Eso no cuenta como aceptarla.';
  }
  const cuando = fechaLargaBogota(respondida_en);
  return estado === EstadoActaEntrega.ACEPTADA_CON_NOTAS
    ? `Aceptada con notas el ${cuando}`
    : `Aceptada el ${cuando}`;
}
