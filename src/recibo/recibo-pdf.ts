import type { ConceptoPago, MedioPago, RolSolicitante } from '@prisma/client';
import {
  fechaLarga,
  fechaLargaBogota,
  medioEnTexto,
  loQueCubre,
  montoEnPesos,
} from './formato-recibo';
import {
  ANCHO,
  COLOR_ANULADO,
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
  concepto: ConceptoPago;
  monto_centavos: number;
  /** Día en que se pagó, según quien lo anotó. */
  fecha_reportada: Date;
  /** null si no se dijo: la fila no sale. */
  medio: MedioPago | null;
  anotado_por: RolSolicitante;
  /** Cómo le dice el arrendador a quien lo anotó por él; null si lo anotó él mismo. */
  anotado_en_su_nombre?: string | null;
  entregado_por: string | null;
  recibido_por: string | null;
  /** Lo que se acordó descontar del mes que cubre. No es plata recibida: solo se menciona. */
  descuento_centavos?: number;
  url_verificacion: string;
  /** Solo en la copia que se arma al pedir un recibo anulado. */
  anulado?: { en: Date; codigo: string };
}

const LEYENDA: Record<RolSolicitante, string> = {
  INQUILINO:
    'Constancia generada por RentCheck del pago reportado por el inquilino y aprobado por el arrendador. ' +
    'No es factura electrónica ni documento equivalente.',
  ARRENDADOR:
    'Constancia generada por RentCheck del pago que anotó el arrendador. ' +
    'No es factura electrónica ni documento equivalente.',
};

/**
 * Recibo de pago en PDF (A4, una página): encabezado con la etiqueta, los datos del pago, el código QR
 * que lleva a la página pública de verificación (dibujado con rectángulos, sin imágenes) y la leyenda
 * de que no es factura electrónica. No lleva la referencia de pago ni la cédula de nadie. Los textos
 * largos se ajustan al ancho; el diseño no desborda la página.
 */
export function construirPdfRecibo(datos: DatosPdfRecibo): Promise<Buffer> {
  return generarPdf(
    {
      titulo: `Recibo de pago ${datos.etiqueta}${datos.anulado ? ' (ANULADO)' : ''}`,
      asunto: datos.anulado
        ? 'Recibo anulado: ya no vale'
        : 'Constancia de pago de arriendo',
    },
    (doc) => dibujar(doc, datos),
  );
}

/** «ANULADO» en grande, arriba de los datos: nadie puede confundir esta copia con el recibo que valía. */
function sello(
  doc: PDFKit.PDFDocument,
  y: number,
  { en, codigo }: NonNullable<DatosPdfRecibo['anulado']>,
): number {
  doc
    .font('Helvetica-Bold')
    .fontSize(44)
    .fillColor(COLOR_ANULADO)
    .text('ANULADO', MARGEN, y, {
      width: ANCHO,
      align: 'center',
      lineBreak: false,
    });
  doc
    .font('Helvetica')
    .fontSize(9)
    .text(
      `Se anuló el ${fechaLargaBogota(en)}. Ya no vale como recibo. Código del original: ${codigo}`,
      MARGEN,
      y + 48,
      { width: ANCHO, align: 'center' },
    );
  return y + 72;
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
  if (datos.anulado) y = sello(doc, y, datos.anulado);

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
  y = fila(doc, y, 'Período que cubre', loQueCubre(datos));
  y = fila(
    doc,
    y,
    datos.anotado_por === 'ARRENDADOR'
      ? 'Fecha del pago'
      : 'Fecha en que el inquilino reportó el pago',
    fechaLarga(datos.fecha_reportada),
  );
  const anotado = datos.anotado_en_su_nombre
    ? `Lo anotó ${datos.anotado_en_su_nombre}, en nombre del arrendador`
    : `Lo anotó ${datos.anotado_por === 'ARRENDADOR' ? 'el arrendador' : 'el inquilino'}`;
  y = datos.medio
    ? fila(doc, y, 'Medio de pago', `${medioEnTexto(datos.medio)}. ${anotado}.`)
    : fila(doc, y, 'Registro', `${anotado}.`);
  const manos = [
    ...(datos.entregado_por ? [`Entregó ${datos.entregado_por}.`] : []),
    ...(datos.recibido_por ? [`Recibió ${datos.recibido_por}.`] : []),
  ];
  if (manos.length > 0) {
    y = fila(doc, y, 'Quién entregó y quién recibió', manos.join(' '));
  }
  if (datos.descuento_centavos) {
    y = fila(
      doc,
      y,
      'Descuento de ese mes',
      `${montoEnPesos(datos.descuento_centavos)}, por un arreglo que pagó el inquilino. No hace parte del monto recibido.`,
    );
  }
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
    .text(
      datos.anotado_en_su_nombre
        ? LEYENDA.ARRENDADOR.replace(
            'que anotó el arrendador',
            'que se anotó en nombre del arrendador',
          )
        : LEYENDA[datos.anotado_por],
      MARGEN,
      y,
      { width: ANCHO },
    );
}
