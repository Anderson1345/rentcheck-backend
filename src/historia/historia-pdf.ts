import {
  fechaLarga,
  fechaLargaBogota,
  mesYAnio,
  montoEnPesos,
} from '../recibo/formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  crearPdfPorFlujo,
  MARGEN,
} from '../recibo/pdf-comun';
import {
  CON_PAGOS_DE_PRUEBA,
  franjaDePrueba,
  PARTE_ES_DE_PRUEBA,
} from '../recibo/marca-de-prueba';
import type { EstadoAlDia } from '../servicio/al-dia.util';
import { conDe, NOMBRE_SERVICIO } from '../servicio/reparto/textos-reparto';
import type { CierreMesDto, ConformeDto } from './dto/historia.dto';
import type { Entrada } from './entrada';

export const ES_UN_RESUMEN =
  'Este es un resumen de lo que hay en RentCheck. No reemplaza el contrato, los recibos ni los demás documentos.';

export interface LugarDelPdf {
  unidad: string;
  direccion: string;
}

const QUIEN = {
  ARRENDADOR: 'Quien arrienda',
  INQUILINO: 'Quien vive ahí',
  SISTEMA: 'RentCheck',
};

function encabezado(
  doc: PDFKit.PDFDocument,
  titulo: string,
  lugar: LugarDelPdf,
  ahora: Date,
): void {
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(COLOR_SECUNDARIO)
    .text('RentCheck', MARGEN, MARGEN, { width: ANCHO });
  doc.font('Helvetica-Bold').fontSize(18).fillColor(COLOR_TEXTO).text(titulo);
  doc
    .font('Helvetica')
    .fontSize(11)
    .text(`${lugar.unidad}, ${lugar.direccion}`)
    .fontSize(9)
    .fillColor(COLOR_SECUNDARIO)
    .text(`Hecho el ${fechaLargaBogota(ahora)}.`)
    .moveDown(0.4)
    .text(ES_UN_RESUMEN)
    .moveDown(1);
}

function apartado(doc: PDFKit.PDFDocument, titulo: string): void {
  doc
    .moveDown(0.6)
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor(COLOR_TEXTO)
    .text(titulo)
    .moveDown(0.2);
}

function renglon(doc: PDFKit.PDFDocument, texto: string, nota?: string): void {
  doc.font('Helvetica').fontSize(10.5).fillColor(COLOR_TEXTO).text(texto);
  if (nota) doc.fontSize(8.5).fillColor(COLOR_SECUNDARIO).text(nota);
  doc.moveDown(0.35);
}

const esDePrueba = ({ antes, despues }: Entrada): boolean =>
  [antes, despues].some(
    (x) => (x as { medio?: string } | null)?.medio === 'EN_LINEA',
  );

function marcar(doc: PDFKit.PDFDocument): void {
  doc.y = franjaDePrueba(doc, doc.y, CON_PAGOS_DE_PRUEBA, PARTE_ES_DE_PRUEBA);
  doc.x = MARGEN;
}

export function pdfDeHistoria(
  entradas: Entrada[],
  lugar: LugarDelPdf,
  ahora = new Date(),
): PDFKit.PDFDocument {
  return crearPdfPorFlujo(
    { titulo: 'Historia del arriendo', asunto: 'Resumen de la historia' },
    (doc) => {
      encabezado(doc, 'Historia del arriendo', lugar, ahora);
      // También si después se anuló: la franja avisa que aquí se nombra alguno.
      if (entradas.some(esDePrueba)) marcar(doc);
      if (entradas.length === 0) renglon(doc, 'No hay nada para mostrar.');
      for (const e of entradas) {
        const quien = e.reconstruido
          ? 'Reconstruido con lo que ya estaba guardado: no se sabe quién ni a qué hora.'
          : e.actor && QUIEN[e.actor];
        renglon(
          doc,
          e.texto,
          [fechaLarga(e.dia), quien, e.lo_hizo].filter(Boolean).join(' · '),
        );
      }
    },
  );
}

const ESTADO: Record<EstadoAlDia, string> = {
  PAGADO: 'pagado',
  POR_CONFIRMAR: 'por confirmar',
  FALTA: 'falta',
  SIN_RECIBO: 'sin recibo',
  NO_LE_TOCA: 'no le toca',
};
const ESTADO_PAGO = {
  PENDIENTE: 'por confirmar',
  APROBADO: 'aprobado',
  RECHAZADO: 'no aprobado',
  REEMPLAZADO: 'cambiado por otro',
  ANULADO: 'anulado',
};
const ESTADO_ARREGLO = {
  PENDIENTE: 'pendiente',
  EN_PROCESO: 'en proceso',
  RESUELTO: 'resuelto',
};
const CONFORME: Record<ConformeDto['estado'], string> = {
  SIN_RESPONDER: 'no ha respondido',
  VIGENTE: 'de acuerdo con este resumen',
  CAMBIO: 'aceptó un resumen anterior; después cambió',
};

export function pdfDeCierre(
  cierre: CierreMesDto,
  lugar: LugarDelPdf,
  ahora = new Date(),
): PDFKit.PDFDocument {
  const mes = mesYAnio(new Date(`${cierre.mes}-01T00:00:00Z`));
  const valor = (centavos: number | null) =>
    centavos === null ? '' : `${montoEnPesos(centavos)}, `;
  const deDia = (texto: string) => fechaLarga(new Date(`${texto}T00:00:00Z`));
  return crearPdfPorFlujo(
    { titulo: `Resumen de ${mes}`, asunto: 'Resumen de un mes del arriendo' },
    (doc) => {
      encabezado(doc, `Resumen de ${mes}`, lugar, ahora);
      if (cierre.con_pagos_de_prueba) marcar(doc);
      if (cierre.aviso) renglon(doc, cierre.aviso);

      apartado(doc, 'Arriendo');
      const { arriendo } = cierre;
      renglon(
        doc,
        `${valor(arriendo.valor_centavos)}${ESTADO[arriendo.estado]}.`,
        `Aprobado y sin desacuerdo: ${montoEnPesos(arriendo.pagado_centavos)}.`,
      );
      for (const pago of cierre.pagos) {
        const respaldo = [
          pago.medio === 'EN_LINEA' ? 'no entró plata de verdad' : null,
          pago.con_comprobante ? 'con comprobante' : 'sin comprobante',
          pago.recibo === null ? null : `recibo número ${pago.recibo}`,
        ];
        renglon(
          doc,
          `Pago ${pago.medio === 'EN_LINEA' ? 'de prueba ' : ''}de ${montoEnPesos(pago.monto_centavos)} del ${deDia(pago.fecha)}: ${ESTADO_PAGO[pago.estado]}.`,
          respaldo.filter(Boolean).join(', '),
        );
      }

      apartado(doc, 'Servicios');
      if (cierre.servicios.length === 0) {
        renglon(doc, 'Nadie ha dicho quién paga los servicios.');
      }
      for (const s of cierre.servicios) {
        const nombre = NOMBRE_SERVICIO[s.servicio].replace(/^(el|la) /, '');
        renglon(
          doc,
          `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)}${s.modo === 'SE_REPARTE' ? ' (su parte)' : ''}: ${valor(s.valor_centavos)}${ESTADO[s.estado]}.`,
          s.con_comprobante ? 'Con comprobante.' : undefined,
        );
      }

      apartado(doc, 'Arreglos');
      if (cierre.arreglos.length === 0) renglon(doc, 'No se pidió ninguno.');
      for (const a of cierre.arreglos) {
        renglon(
          doc,
          `Pedido el ${deDia(a.pedido)}: ${ESTADO_ARREGLO[a.estado]} al terminar el mes.`,
        );
      }

      apartado(doc, 'Desacuerdos');
      if (cierre.desacuerdos.length === 0) renglon(doc, 'No hubo.');
      for (const d of cierre.desacuerdos) {
        renglon(
          doc,
          `${d.servicio ? `Sobre la parte ${conDe(NOMBRE_SERVICIO[d.servicio])}` : 'Sobre un pago'}: ${d.abierto ? 'sigue abierto' : 'cerrado'}.`,
        );
      }

      apartado(doc, 'Qué dijo cada parte');
      renglon(
        doc,
        `Quien arrienda: ${CONFORME[cierre.conformes.arrendador.estado]}.`,
      );
      renglon(
        doc,
        `Quien vive ahí: ${CONFORME[cierre.conformes.inquilino.estado]}.`,
      );
      doc
        .moveDown(0.5)
        .fontSize(8)
        .fillColor(COLOR_SECUNDARIO)
        .text(`Huella de este resumen: ${cierre.huella}`);
    },
  );
}
