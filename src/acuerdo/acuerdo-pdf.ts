import type { ConceptoPago } from '@prisma/client';
import {
  fechaLarga,
  fechaLargaBogota,
  loQueCubre,
  montoEnPesos,
} from '../recibo/formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  dibujarQr,
  generarPdf,
  LADO_QR,
  MARGEN,
} from '../recibo/pdf-comun';
import { CON_PAGOS_DE_PRUEBA, franjaDePrueba } from '../recibo/marca-de-prueba';

export interface DatosPdfAcuerdo {
  /** "AP-000012". */
  etiqueta: string;
  emitido_en: Date;
  aceptado_en: Date;
  arrendador_nombre: string;
  /** El que quedó en el contrato. */
  inquilino_nombre: string;
  lugar: string;
  total_centavos: number;
  cubiertos: {
    concepto: ConceptoPago;
    periodo: Date | null;
    valor_centavos: number;
  }[];
  cuotas: { numero: number; vence: Date; valor_centavos: number }[];
  /** Si reemplazó a uno anterior. */
  reemplaza: boolean;
  codigo_verificacion: string;
  url_verificacion: string;
  /** Cuando se aceptó, la cuenta ya tenía pagos de prueba: lo que falta se calculó con ellos. */
  con_pagos_de_prueba?: boolean;
}

/** Lo que el documento dice de sí mismo, y nada más: no promete efectos legales. */
export const LO_QUE_ES =
  'Las dos partes aceptaron este acuerdo desde su cuenta de RentCheck. Las cuotas suman exactamente lo que se debía: no tiene intereses ni cobros adicionales. No cambia el contrato de arrendamiento: el arriendo de cada mes se sigue pagando aparte.';

export function construirPdfAcuerdo(datos: DatosPdfAcuerdo): Promise<Buffer> {
  return generarPdf(
    {
      titulo: `Acuerdo de pago ${datos.etiqueta}`,
      asunto: 'Acuerdo para pagar por cuotas',
    },
    (doc) => dibujar(doc, datos),
  );
}

function dibujar(doc: PDFKit.PDFDocument, datos: DatosPdfAcuerdo): void {
  const parrafo = (texto: string, tamano = 11, color = COLOR_TEXTO) =>
    doc
      .font('Helvetica')
      .fontSize(tamano)
      .fillColor(color)
      .text(texto, MARGEN, doc.y, { width: ANCHO });
  const titulo = (texto: string) => {
    doc.moveDown(0.8);
    doc
      .font('Helvetica-Bold')
      .fontSize(13)
      .fillColor(COLOR_TEXTO)
      .text(texto, MARGEN, doc.y, { width: ANCHO });
    doc.moveDown(0.3);
  };

  parrafo('RentCheck', 10, COLOR_SECUNDARIO);
  doc
    .font('Helvetica-Bold')
    .fontSize(20)
    .fillColor(COLOR_TEXTO)
    .text(`Acuerdo de pago ${datos.etiqueta}`, { width: ANCHO });
  doc.moveDown(0.6);
  if (datos.con_pagos_de_prueba) {
    doc.y = franjaDePrueba(
      doc,
      doc.y,
      CON_PAGOS_DE_PRUEBA,
      'Lo que falta se calculó contando pagos de prueba, en los que no entró plata de verdad.',
    );
  }
  parrafo(`Arrendador: ${datos.arrendador_nombre}`);
  parrafo(`Inquilino: ${datos.inquilino_nombre}`);
  parrafo(`Lugar: ${datos.lugar}`);
  parrafo(`Aceptado el ${fechaLargaBogota(datos.aceptado_en)}`);
  parrafo(`Documento emitido el ${fechaLargaBogota(datos.emitido_en)}`);
  if (datos.reemplaza) {
    parrafo('Reemplaza a un acuerdo anterior por lo que faltaba pagar.');
  }

  titulo('Qué cubre');
  for (const c of datos.cubiertos) {
    parrafo(
      `${loQueCubre({ concepto: c.concepto, periodo: c.periodo ?? datos.aceptado_en })}: ${montoEnPesos(c.valor_centavos)}`,
    );
  }
  doc
    .font('Helvetica-Bold')
    .text(`Total: ${montoEnPesos(datos.total_centavos)}`);

  titulo(`Las ${datos.cuotas.length} cuotas`);
  for (const c of datos.cuotas) {
    parrafo(
      `Cuota ${c.numero}: ${montoEnPesos(c.valor_centavos)}, a más tardar el ${fechaLarga(c.vence)}`,
    );
  }

  titulo('Cómo funciona');
  parrafo(LO_QUE_ES);
  parrafo(
    'Cada pago cubre primero lo más viejo. Si se cambia o se termina, lo pagado se queda donde cubrió.',
  );

  // El QR y su texto, siempre juntos.
  const alto = LADO_QR + 40;
  if (doc.y + alto > doc.page.height - MARGEN) doc.addPage();
  const y = doc.y + 16;
  dibujarQr(doc, datos.url_verificacion, MARGEN, y);
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor(COLOR_SECUNDARIO)
    .text(
      'Escanea el código QR o abre el enlace para comprobar que RentCheck emitió este documento y si el acuerdo sigue vigente.',
      MARGEN + LADO_QR + 20,
      y + 24,
      { width: ANCHO - LADO_QR - 20 },
    )
    .text(`Código: ${datos.codigo_verificacion}`)
    .text(datos.url_verificacion);
}
