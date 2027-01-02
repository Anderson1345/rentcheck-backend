import { fechaLarga, fechaLargaBogota } from './formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  dibujarQr,
  fila,
  generarPdf,
  LADO_QR,
  linea,
  MARGEN,
} from './pdf-comun';
import {
  CON_PAGOS_DE_PRUEBA,
  franjaDePrueba,
  PARTE_ES_DE_PRUEBA,
} from './marca-de-prueba';

export interface DatosPdfPazYSalvo {
  /** "PS-000045". */
  etiqueta: string;
  numero: number;
  emitido_en: Date;
  /** Día (Bogotá) hasta el que se certifica; siempre el día de la emisión. */
  fecha_corte: Date;
  arrendador_nombre: string;
  /** Nombre de la copia del contrato (lo que firmó el arrendador), no del perfil global. */
  inquilino_nombre: string;
  inmueble_direccion: string;
  unidad_nombre: string;
  codigo_verificacion: string;
  url_verificacion: string;
  /** Algo de lo que da por pagado se pagó con pagos de prueba: lo dice de lado a lado. */
  con_pagos_de_prueba?: boolean;
}

const AFIRMACION =
  'A la fecha de corte, según los registros de RentCheck, el inquilino no tiene cánones de arrendamiento vencidos ni pendientes de revisión en este contrato.';
const ACLARACION =
  'Este documento no certifica servicios públicos, cuotas de administración, daños ni depósito de garantía. ' +
  'Constancia generada por RentCheck; no es factura electrónica ni documento equivalente.';

/**
 * Paz y salvo de cánones en PDF (A4, una página), en el estilo del recibo: título, número, fecha de corte,
 * arrendador, inquilino e inmueble, la afirmación y sus límites, y el código QR con el código de
 * verificación. La huella SHA-256 es la del propio archivo, así que no puede ir dentro de él: se ve en la
 * página pública de verificación. Solo usa los datos personales del recibo (sin cédula ni montos).
 */
export function construirPdfPazYSalvo(
  datos: DatosPdfPazYSalvo,
): Promise<Buffer> {
  return generarPdf(
    {
      titulo: `Paz y salvo de cánones ${datos.etiqueta}${datos.con_pagos_de_prueba ? ` (${CON_PAGOS_DE_PRUEBA})` : ''}`,
      asunto: 'Constancia de paz y salvo de cánones de arrendamiento',
    },
    (doc) => dibujar(doc, datos),
  );
}

function dibujar(doc: PDFKit.PDFDocument, datos: DatosPdfPazYSalvo): void {
  // Encabezado.
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(COLOR_SECUNDARIO)
    .text('RentCheck', MARGEN, MARGEN, { width: ANCHO, lineBreak: false });
  doc
    .font('Helvetica-Bold')
    .fontSize(16)
    .fillColor(COLOR_TEXTO)
    .text(datos.etiqueta, MARGEN, MARGEN - 3, {
      width: ANCHO,
      align: 'right',
      lineBreak: false,
    });
  doc
    .font('Helvetica-Bold')
    .fontSize(20)
    .text('Paz y salvo de cánones de arrendamiento', MARGEN, MARGEN + 22, {
      width: ANCHO,
      lineBreak: false,
    });
  let y = MARGEN + 60;
  linea(doc, y);
  y += 16;
  if (datos.con_pagos_de_prueba) {
    y = franjaDePrueba(doc, y, CON_PAGOS_DE_PRUEBA, PARTE_ES_DE_PRUEBA);
  }

  // Datos del contrato.
  y = fila(doc, y, 'Fecha de corte', fechaLarga(datos.fecha_corte));
  y = fila(doc, y, 'Fecha de emisión', fechaLargaBogota(datos.emitido_en));
  y = fila(doc, y, 'Arrendador', datos.arrendador_nombre);
  y = fila(doc, y, 'Inquilino', datos.inquilino_nombre);
  y = fila(
    doc,
    y,
    'Inmueble',
    `${datos.unidad_nombre}, ${datos.inmueble_direccion}`,
  );

  // Lo que certifica y lo que no.
  doc.font('Helvetica').fontSize(12).fillColor(COLOR_TEXTO);
  doc.text(AFIRMACION, MARGEN, y, { width: ANCHO });
  y += doc.heightOfString(AFIRMACION, { width: ANCHO }) + 12;
  doc.font('Helvetica').fontSize(9).fillColor(COLOR_SECUNDARIO);
  doc.text(ACLARACION, MARGEN, y, { width: ANCHO });
  y += doc.heightOfString(ACLARACION, { width: ANCHO }) + 14;

  // Código QR y cómo verificarlo.
  linea(doc, y);
  y += 16;
  dibujarQr(doc, datos.url_verificacion, MARGEN, y);
  const xTexto = MARGEN + LADO_QR + 20;
  const anchoTexto = ANCHO - LADO_QR - 20;
  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor(COLOR_TEXTO)
    .text('Verifica este documento', xTexto, y + 8, { width: anchoTexto });
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(COLOR_SECUNDARIO)
    .text(
      'Escanea el código QR con la cámara de tu celular, o abre el enlace de abajo, para comprobar que este paz y salvo es auténtico. La página muestra el número, la fecha de corte y la huella SHA-256 del archivo.',
      xTexto,
      y + 28,
      { width: anchoTexto },
    );
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(COLOR_SECUNDARIO)
    .text('Código de verificación', xTexto, y + 88, { width: anchoTexto });
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor(COLOR_TEXTO)
    .text(datos.codigo_verificacion, xTexto, y + 100, { width: anchoTexto });
  y += LADO_QR + 10;
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(COLOR_TEXTO)
    .text(datos.url_verificacion, MARGEN, y, { width: ANCHO });
}
