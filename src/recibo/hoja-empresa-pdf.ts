import type { TipoDocumentoIdentidad, TipoServicio } from '@prisma/client';
import {
  documentoCompleto,
  documentoDeQuienArrienda,
} from '../common/documento-identidad.util';
import { NOMBRE_SERVICIO } from '../servicio/reparto/textos-reparto';
import { fechaLarga, fechaLargaBogota, montoEnPesos } from './formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  crearPdfPorFlujo,
  MARGEN,
} from './pdf-comun';

export const NO_REEMPLAZA =
  'Esta hoja solo reúne los datos del arriendo. No reemplaza el formato de la empresa de servicios ni la garantía que ella pida (Decreto 1077 de 2015, artículos 2.1.4.1.1 y siguientes, que reglamenta el artículo 15 de la Ley 820 de 2003).';
/** Para llenar a mano. */
const EN_BLANCO = '_'.repeat(34);

export interface DatosHojaEmpresa {
  arrendador: {
    nombre: string;
    cedula: string | null;
    tipo_documento: TipoDocumentoIdentidad | null;
    telefono: string | null;
    correo: string | null;
  };
  inmueble: {
    direccion: string;
    unidad: string;
    ciudad: string;
    barrio: string | null;
    estrato: number | null;
    matricula: string | null;
  };
  inquilino: {
    nombre: string;
    cedula: string | null;
    tipo_documento: TipoDocumentoIdentidad | null;
    telefono: string | null;
  };
  contrato: { inicio: Date; fin: Date; canon_centavos: number };
  cuentas: { servicio: TipoServicio; numero: string | null }[];
}

/** «Cédula de extranjería n.º 345678». Si falta, el renglón queda como siempre, para llenarlo a mano. */
function documento(
  siFalta: string,
  { cedula, tipo_documento }: DatosHojaEmpresa['inquilino'],
  escribir: typeof documentoCompleto,
): [string, string | null] {
  if (!cedula?.trim()) return [siFalta, null];
  const texto = escribir(tipo_documento, cedula);
  return ['Documento', texto[0].toUpperCase() + texto.slice(1)];
}

export function pdfHojaEmpresa(
  datos: DatosHojaEmpresa,
  ahora = new Date(),
): PDFKit.PDFDocument {
  return crearPdfPorFlujo(
    {
      titulo: 'Datos para la empresa de servicios',
      asunto: 'Datos del arriendo para la empresa de servicios',
    },
    (doc) => {
      const apartado = (titulo: string, campos: [string, string | null][]) => {
        doc
          .moveDown(0.7)
          .font('Helvetica-Bold')
          .fontSize(12)
          .fillColor(COLOR_TEXTO)
          .text(titulo)
          .moveDown(0.2);
        for (const [nombre, valor] of campos) {
          doc
            .font('Helvetica')
            .fontSize(10.5)
            .fillColor(COLOR_SECUNDARIO)
            .text(`${nombre}: `, { continued: true })
            .fillColor(COLOR_TEXTO)
            .text(valor?.trim() ? valor : EN_BLANCO)
            .moveDown(0.25);
        }
      };

      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor(COLOR_TEXTO)
        .text('Datos para la empresa de servicios', MARGEN, MARGEN, {
          width: ANCHO,
        })
        .moveDown(0.4)
        .fontSize(10.5)
        .text(NO_REEMPLAZA)
        .moveDown(0.3)
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLOR_SECUNDARIO)
        .text(`Hecha en RentCheck el ${fechaLargaBogota(ahora)}.`);

      const { arrendador, inmueble, inquilino, contrato } = datos;
      apartado('Quien arrienda', [
        ['Nombre', arrendador.nombre],
        documento('Cédula o NIT', arrendador, documentoDeQuienArrienda),
        ['Teléfono', arrendador.telefono],
        ['Correo', arrendador.correo],
      ]);
      apartado('El inmueble', [
        ['Dirección', inmueble.direccion],
        ['Unidad', inmueble.unidad],
        ['Barrio', inmueble.barrio],
        ['Ciudad', inmueble.ciudad],
        ['Estrato', inmueble.estrato === null ? null : `${inmueble.estrato}`],
        ['Matrícula inmobiliaria', inmueble.matricula],
      ]);
      apartado('Quien vive ahí', [
        ['Nombre', inquilino.nombre],
        documento('Cédula', inquilino, documentoCompleto),
        ['Teléfono', inquilino.telefono],
      ]);
      apartado('El contrato de vivienda', [
        ['Empezó el', fechaLarga(contrato.inicio)],
        ['Termina el', fechaLarga(contrato.fin)],
        ['Arriendo mensual', montoEnPesos(contrato.canon_centavos)],
      ]);
      apartado(
        'Números de cuenta',
        datos.cuentas.map(({ servicio, numero }) => [
          NOMBRE_SERVICIO[servicio].replace(/^(el|la) (.)/, (_, _a, letra) =>
            String(letra).toUpperCase(),
          ),
          numero,
        ]),
      );
      doc
        .moveDown(2)
        .fontSize(10.5)
        .fillColor(COLOR_TEXTO)
        .text(`Firma de quien arrienda: ${EN_BLANCO}`)
        .moveDown(1.2)
        .text(`Firma de quien vive ahí: ${EN_BLANCO}`);
    },
  );
}
