import {
  fechaLarga,
  fechaLargaBogota,
  mesYAnio,
  montoEnPesos,
} from './formato-recibo';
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

export interface DatosPdfRecibo {
  /** "R-000123". */
  etiqueta: string;
  numero: number;
  emitido_en: Date;
  arrendador_nombre: string;
  /** Nombre de la copia del contrato (lo que firmó el arrendador), no del perfil global. */
  inquilino_nombre: string;
  inmueble_direccion: string;
  unidad_nombre: string;
  /** Primer día del mes que cubre el pago. */
  periodo: Date;
  monto_centavos: number;
  /** Día en que el inquilino dice que pagó. */
  fecha_reportada: Date;
  url_verificacion: string;
}

const LEYENDA =
  'Constancia generada por RentCheck del pago reportado por el inquilino y aprobado por el arrendador. ' +
  'No es factura electrónica ni documento equivalente.';

/**
 * Recibo de pago en PDF (A4, una página): encabezado con la etiqueta, los datos del pago, el código QR
 * que lleva a la página pública de verificación (dibujado con rectángulos, sin imágenes) y la leyenda
 * de que no es factura electrónica. No lleva la referencia de pago ni la cédula de nadie. Los textos
 * largos se ajustan al ancho; el diseño no desborda la página.
 */
export function construirPdfRecibo(datos: DatosPdfRecibo): Promise<Buffer> {
  return generarPdf(
    {
      titulo: `Recibo de pago ${datos.etiqueta}`,
      asunto: 'Constancia de pago de arriendo',
    },
    (doc) => dibujar(doc, datos),
  );
}

function dibujar(doc: PDFKit.PDFDocument, datos: DatosPdfRecibo): void {
  // Encabezado.
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(COLOR_SECUNDARIO)
    .text('RentCheck', MARGEN, MARGEN, { width: ANCHO, lineBreak: false });
  doc
    .font('Helvetica-Bold')
    .fontSize(24)
    .fillColor(COLOR_TEXTO)
    .text('Recibo de pago', MARGEN, MARGEN + 16, {
      width: ANCHO,
      lineBreak: false,
    });
  doc
    .font('Helvetica-Bold')
    .fontSize(24)
    .text(datos.etiqueta, MARGEN, MARGEN + 16, {
      width: ANCHO,
      align: 'right',
      lineBreak: false,
    });
  let y = MARGEN + 56;
  linea(doc, y);
  y += 16;

  // Datos del pago.
  y = fila(doc, y, 'Fecha de emisión', fechaLargaBogota(datos.emitido_en));
  y = fila(doc, y, 'Arrendador', datos.arrendador_nombre);
  y = fila(doc, y, 'Inquilino', datos.inquilino_nombre);
  y = fila(
    doc,
    y,
    'Inmueble',
    `${datos.unidad_nombre}, ${datos.inmueble_direccion}`,
  );
  y = fila(doc, y, 'Período que cubre', mesYAnio(datos.periodo));
  y = fila(
    doc,
    y,
    'Fecha en que el inquilino reportó el pago',
    fechaLarga(datos.fecha_reportada),
  );
  y = fila(doc, y, 'Monto recibido', montoEnPesos(datos.monto_centavos), true);

  // Código QR y cómo verificarlo.
  y += 4;
  linea(doc, y);
  y += 16;
  dibujarQr(doc, datos.url_verificacion, MARGEN, y);
  const xTexto = MARGEN + LADO_QR + 20;
  const anchoTexto = ANCHO - LADO_QR - 20;
  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor(COLOR_TEXTO)
    .text('Verifica este recibo', xTexto, y + 8, { width: anchoTexto });
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(COLOR_SECUNDARIO)
    .text(
      'Escanea el código QR con la cámara de tu celular, o abre el enlace de abajo, para comprobar que este recibo es auténtico. La página muestra el número, la fecha del pago, el monto, el período y la huella SHA-256 del archivo.',
      xTexto,
      y + 28,
      { width: anchoTexto },
    );
  y += LADO_QR + 10;
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(COLOR_TEXTO)
    .text(datos.url_verificacion, MARGEN, y, { width: ANCHO });
  y += doc.heightOfString(datos.url_verificacion, { width: ANCHO }) + 14;

  // Leyenda.
  linea(doc, y);
  y += 10;
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(COLOR_SECUNDARIO)
    .text(LEYENDA, MARGEN, y, { width: ANCHO });
}
