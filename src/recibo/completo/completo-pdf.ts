import { fechaLarga, fechaLargaBogota } from '../formato-recibo';
import type { DatosPdfPazYSalvo } from '../paz-y-salvo-pdf';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  dibujarQr,
  generarPdf,
  LADO_QR,
  linea,
  MARGEN,
} from '../pdf-comun';
import {
  CON_PAGOS_DE_PRUEBA,
  franjaDePrueba,
  PARTE_ES_DE_PRUEBA,
} from '../marca-de-prueba';
import type { GruposPazYSalvoDto } from './completo.dto';

export const TITULOS = {
  con_respaldo: 'Con respaldo en RentCheck',
  dice_arrendador: 'Lo dice quien arrienda',
  sin_comprobar: 'Sin comprobar',
};
const ALTO_DEL_QR = LADO_QR + 50;

/** El paz y salvo completo: tres grupos que no se mezclan. Puede ocupar varias páginas. */
export function construirPdfCompleto(
  datos: DatosPdfPazYSalvo & { grupos: GruposPazYSalvoDto },
): Promise<Buffer> {
  return generarPdf(
    {
      titulo: `Paz y salvo ${datos.etiqueta}${datos.con_pagos_de_prueba ? ` (${CON_PAGOS_DE_PRUEBA})` : ''}`,
      asunto: 'Paz y salvo del arriendo',
    },
    (doc) => {
      const chico = (texto: string) =>
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLOR_SECUNDARIO)
          .text(texto);
      const normal = (texto: string) =>
        doc.font('Helvetica').fontSize(11).fillColor(COLOR_TEXTO).text(texto);
      const titulo = (texto: string, nota: string) => {
        doc
          .moveDown(0.8)
          .font('Helvetica-Bold')
          .fontSize(13)
          .fillColor(COLOR_TEXTO)
          .text(texto);
        chico(nota).moveDown(0.3);
      };

      doc.x = MARGEN;
      chico(`RentCheck · ${datos.etiqueta}`);
      doc
        .font('Helvetica-Bold')
        .fontSize(20)
        .fillColor(COLOR_TEXTO)
        .text('Paz y salvo del arriendo')
        .moveDown(0.4);
      if (datos.con_pagos_de_prueba) {
        doc.y = franjaDePrueba(
          doc,
          doc.y,
          CON_PAGOS_DE_PRUEBA,
          PARTE_ES_DE_PRUEBA,
        );
        doc.x = MARGEN;
      }
      normal(`Hasta el ${fechaLarga(datos.fecha_corte)}`);
      normal(`Arrendador: ${datos.arrendador_nombre}`);
      normal(`Inquilino: ${datos.inquilino_nombre}`);
      normal(`Lugar: ${datos.unidad_nombre}, ${datos.inmueble_direccion}`);
      chico(`Emitido el ${fechaLargaBogota(datos.emitido_en)}.`);

      const { con_respaldo, dice_arrendador, sin_comprobar } = datos.grupos;
      titulo(
        TITULOS.con_respaldo,
        'Pagos aprobados y recibos con comprobante guardado.',
      );
      if (con_respaldo.length === 0) normal('Nada.');
      for (const { texto } of con_respaldo) normal(`• ${texto}`);

      if (dice_arrendador) {
        titulo(
          TITULOS.dice_arrendador,
          'Está como lo escribió. RentCheck no lo comprobó.',
        );
        normal(`Estado del lugar: ${dice_arrendador.estado_del_lugar}`);
        normal(
          `Llaves devueltas: ${dice_arrendador.llaves_devueltas ? 'sí' : 'no'}.`,
        );
        const { juegos_de_llaves } = dice_arrendador;
        if (juegos_de_llaves) normal(`Juegos de llaves: ${juegos_de_llaves}.`);
      }

      titulo(
        TITULOS.sin_comprobar,
        'Este documento no dice si esto está pago o no.',
      );
      for (const { texto } of sin_comprobar) normal(`• ${texto}`);

      doc.moveDown(1);
      if (doc.y + ALTO_DEL_QR > doc.page.height - MARGEN) doc.addPage();
      const y = doc.y;
      linea(doc, y);
      dibujarQr(doc, datos.url_verificacion, MARGEN, y + 12);
      const x = MARGEN + LADO_QR + 20;
      const width = ANCHO - LADO_QR - 20;
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor(COLOR_TEXTO)
        .text('Verifica este documento', x, y + 20, { width })
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLOR_SECUNDARIO)
        .text(
          'Escanea el código o abre el enlace. La página muestra los tres grupos, sin lo que escribió quien arrienda, y la huella SHA-256 del archivo.',
          { width },
        )
        .moveDown(0.5)
        .text(`Código: ${datos.codigo_verificacion}`, { width })
        .moveDown(0.5)
        .fontSize(8)
        .text(datos.url_verificacion, { width });
    },
  );
}
