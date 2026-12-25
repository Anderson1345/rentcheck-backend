import {
  fechaLarga,
  fechaLargaBogota,
  medioEnTexto,
  mesYAnio,
  montoEnPesos,
} from '../recibo/formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  linea,
  MARGEN,
} from '../recibo/pdf-comun';
import { crearPdfConFotos, fotosEnDosColumnas } from '../recibo/pdf-con-fotos';
import type { MesPropioDto, PagoPropioDto } from './dto/mi-arriendo.dto';

/** Es la primera línea del PDF, antes del título: que nadie lo confunda con un recibo. */
export const LO_ANOTO_QUIEN_VIVE_AHI =
  'Estas anotaciones las hizo quien vive ahí. Nadie más las ha confirmado.';
export const SALVO_LO_DEL_CONTRATO =
  'Estas anotaciones las hizo quien vive ahí. Nadie más las ha confirmado, salvo los pagos que dicen «está en el contrato».';

interface Foto {
  espacio: string | null;
  subida_en: Date;
  ruta: string;
}

interface DanoConFotos {
  que_paso: string;
  avisado_el: Date | null;
  avisado_como: string | null;
  arreglado_el: Date | null;
  creado_en: Date;
  fotos: Foto[];
}

export interface DatosDeMiArriendo {
  nombre: string;
  lugar: string;
  valor_centavos: number;
  dia_pago: number;
  desde: Date;
  hecho_en: Date;
  meses: MesPropioDto[];
  pagos: PagoPropioDto[];
  danos: DanoConFotos[];
  fotos: Foto[];
}

const dia = (texto: string) => fechaLarga(new Date(`${texto}T00:00:00Z`));
const mes = (texto: string) => mesYAnio(new Date(`${texto}-01T00:00:00Z`));

function textoDePago(p: PagoPropioDto): string {
  const partes = [
    `${montoEnPesos(p.valor_centavos)} el ${dia(p.fecha)}, ${medioEnTexto(p.medio).toLowerCase()}`,
  ];
  if (p.pago_id) partes.push('está en el contrato');
  else if (p.desde_el_enlace === 'MARCADO') {
    // Nunca «confirmado»: el enlace lo pudo abrir cualquiera.
    partes.push('se marcó como recibido desde el enlace');
  }
  return `${partes.join('; ')}.${p.nota ? ` Nota: «${p.nota}»` : ''}`;
}

/** Las anotaciones de quien vive ahí, por flujo y sin guardarse (BK2 G7). No tiene número ni huella: no es un documento. */
export function pdfDeMiArriendo(
  datos: DatosDeMiArriendo,
  descargar: (ruta: string) => Promise<Buffer>,
): PDFKit.PDFDocument {
  return crearPdfConFotos(
    { titulo: 'Mi arriendo', asunto: 'Anotaciones de quien vive ahí' },
    async (doc) => {
      const escribir = (
        texto: string,
        { tamano = 10, color = COLOR_TEXTO, negrita = false, sangria = 0 } = {},
      ) =>
        doc
          .font(negrita ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(tamano)
          .fillColor(color)
          .text(texto, MARGEN + sangria, doc.y, { width: ANCHO - sangria });
      const titulo = (texto: string) => {
        doc.moveDown(1.2);
        if (doc.y > doc.page.height - MARGEN - 90) doc.addPage();
        escribir(texto, { tamano: 14, negrita: true });
        linea(doc, doc.y + 4);
        doc.y += 12;
      };
      const poner = (fotos: Foto[], deQue: string) =>
        fotosEnDosColumnas(
          doc,
          fotos.map((f) => ({
            titulo: f.espacio ?? deQue,
            detalle: `Se subió el ${fechaLargaBogota(f.subida_en)}`,
            leer: () => descargar(f.ruta),
          })),
        );

      doc.y = MARGEN;
      escribir(
        datos.pagos.some((p) => p.pago_id)
          ? SALVO_LO_DEL_CONTRATO
          : LO_ANOTO_QUIEN_VIVE_AHI,
        { tamano: 11, negrita: true },
      );
      doc.moveDown(0.8);
      escribir('Mi arriendo', { tamano: 20, negrita: true });
      escribir(datos.lugar, { tamano: 12 });
      doc.moveDown(0.4);
      escribir(`Lo anotó: ${datos.nombre}`);
      escribir(
        `Arriendo: ${montoEnPesos(datos.valor_centavos)} al mes. Se paga el día ${datos.dia_pago}.`,
      );
      escribir(`Desde ${mesYAnio(datos.desde)}.`);
      escribir(`Hecho el ${fechaLargaBogota(datos.hecho_en)} con RentCheck.`, {
        color: COLOR_SECUNDARIO,
      });

      titulo('Pagos anotados');
      const vigentes = datos.pagos.filter((p) => !p.anulado_en);
      for (const m of datos.meses) {
        const delMes = vigentes.filter((p) => p.mes === m.mes);
        escribir(
          `${mes(m.mes)}: ${delMes.length > 0 ? montoEnPesos(m.anotado_centavos) : 'sin anotar'}`,
          { negrita: delMes.length > 0 },
        );
        for (const p of delMes) escribir(textoDePago(p), { sangria: 18 });
      }
      doc.moveDown(0.4);
      escribir(
        'Un mes sin anotar no dice que se deba: solo que aquí no hay nada escrito.',
        { tamano: 9, color: COLOR_SECUNDARIO },
      );

      titulo('Daños');
      if (datos.danos.length === 0) escribir('No hay daños anotados.');
      for (const d of datos.danos) {
        escribir(d.que_paso, { negrita: true });
        const partes = [
          `Se anotó el ${fechaLargaBogota(d.creado_en)}`,
          d.avisado_el &&
            `se avisó el ${fechaLarga(d.avisado_el)}${d.avisado_como ? ` (${d.avisado_como})` : ''}`,
          d.arreglado_el && `quedó arreglado el ${fechaLarga(d.arreglado_el)}`,
        ].filter(Boolean);
        escribir(`${partes.join('; ')}.`, { color: COLOR_SECUNDARIO });
        doc.moveDown(0.4);
        await poner(d.fotos, 'Foto del daño');
      }

      titulo('Fotos del lugar');
      if (datos.fotos.length === 0) escribir('No hay fotos guardadas.');
      await poner(datos.fotos, 'Foto');
    },
  );
}
