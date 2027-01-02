import { fechaLarga, mesYAnio, montoEnPesos } from '../recibo/formato-recibo';
import {
  ANCHO,
  COLOR_SECUNDARIO,
  COLOR_TEXTO,
  crearPdfPorFlujo,
  linea,
  MARGEN,
} from '../recibo/pdf-comun';
import { CON_PAGOS_DE_PRUEBA, franjaDePrueba } from '../recibo/marca-de-prueba';
import { armarResumen, type DatosDelAnio } from './armar-resumen';
import { filasDelAnio, NOMBRE_CATEGORIA } from './filas-del-anio';

export const ES_LO_ANOTADO =
  'Este es un resumen de lo anotado en RentCheck. No es una declaración de impuestos ni la reemplaza.';
const ANCHO_VALOR = 120;

const pesos = (centavos: number) =>
  centavos < 0 ? `-${montoEnPesos(-centavos)}` : montoEnPesos(centavos);
const deDia = (texto: string) => fechaLarga(new Date(`${texto}T00:00:00Z`));
const cuantos = (n: number, uno: string, varios: string) =>
  `${n} ${n === 1 ? uno : varios}`;

/** El año en PDF, por flujo y sin guardarse (BK4 J2). Dice lo mismo que `armarResumen`. */
export function pdfDelAnio(datos: DatosDelAnio): PDFKit.PDFDocument {
  const resumen = armarResumen(datos);
  const { arreglos } = resumen;
  const titulo = `Gastos y resumen de ${resumen.anio}`;
  return crearPdfPorFlujo(
    { titulo, asunto: 'Resumen de lo anotado en RentCheck' },
    (doc) => {
      const escribir = (
        texto: string,
        { tamano = 10, color = COLOR_TEXTO, negrita = false } = {},
      ) =>
        doc
          .font(negrita ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(tamano)
          .fillColor(color)
          .text(texto, MARGEN, doc.y, { width: ANCHO });
      const nota = (texto: string) =>
        escribir(texto, { tamano: 8.5, color: COLOR_SECUNDARIO });
      const conEspacio = (alto: number) => {
        if (doc.y + alto > doc.page.height - MARGEN) doc.addPage();
      };
      const apartado = (texto: string) => {
        conEspacio(70);
        doc.moveDown(1);
        escribir(texto, { tamano: 13, negrita: true });
        linea(doc, doc.y + 3);
        doc.y += 10;
      };
      /** El texto a la izquierda y el valor a la derecha, en el mismo renglón. */
      const renglon = (
        texto: string,
        valor: string,
        { detalle = '', negrita = false } = {},
      ) => {
        const width = ANCHO - ANCHO_VALOR;
        doc
          .font(negrita ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(10)
          .fillColor(COLOR_TEXTO);
        conEspacio(doc.heightOfString(texto, { width }) + (detalle ? 24 : 6));
        const { y } = doc;
        doc.text(texto, MARGEN, y, { width });
        const abajo = doc.y;
        doc.text(valor, MARGEN + width, y, {
          width: ANCHO_VALOR,
          align: 'right',
        });
        doc.y = abajo;
        if (detalle) nota(detalle);
        doc.y += 4;
      };

      doc.y = MARGEN;
      escribir('RentCheck', { color: COLOR_SECUNDARIO });
      escribir(titulo, { tamano: 18, negrita: true });
      escribir(ES_LO_ANOTADO, { negrita: true });
      nota(`Va hasta el ${deDia(resumen.hasta)}.`);
      const dePrueba = resumen.recibido_de_prueba_centavos;
      if (dePrueba > 0) {
        doc.y = franjaDePrueba(
          doc,
          doc.y + 8,
          CON_PAGOS_DE_PRUEBA,
          `De lo recibido, ${pesos(dePrueba)} es de prueba: no entró plata de verdad.`,
        );
      }
      doc.moveDown(1);
      renglon('Recibido', pesos(resumen.recibido_centavos), {
        detalle: 'Los pagos aprobados, por el día en que se pagaron.',
      });
      if (dePrueba > 0) {
        renglon('De eso, de prueba (no entró plata)', pesos(dePrueba));
      }
      renglon('Gastado', pesos(resumen.gastado_centavos));
      renglon('Lo que quedó', pesos(resumen.quedo_centavos), { negrita: true });

      apartado('En qué se gastó');
      const categorias = resumen.por_categoria.filter(
        (c) => c.gastado_centavos > 0,
      );
      if (categorias.length === 0) escribir('No hay gastos anotados.');
      for (const c of categorias) {
        renglon(NOMBRE_CATEGORIA[c.categoria], pesos(c.gastado_centavos));
      }
      if (arreglos.con_costo.length > 0) {
        nota(
          'Los arreglos con costo se suman solos. Lo que pagó por ellos quien vive ahí está en lo recibido; lo que se le descontó del arriendo ya se restó.',
        );
      }
      if (arreglos.sin_costo > 0) {
        nota(
          `${cuantos(arreglos.sin_costo, 'arreglo', 'arreglos')} sin costo anotado.`,
        );
      }
      if (arreglos.sin_fecha > 0) {
        nota(
          `${cuantos(arreglos.sin_fecha, 'arreglo no suma porque no se sabe', 'arreglos no suman porque no se sabe')} qué día quedó resuelto.`,
        );
      }

      const cuenta = (t: {
        recibido_centavos: number;
        recibido_de_prueba_centavos: number;
        gastado_centavos: number;
      }) =>
        `Recibido ${pesos(t.recibido_centavos)}${t.recibido_de_prueba_centavos > 0 ? ` (de prueba: ${pesos(t.recibido_de_prueba_centavos)})` : ''}, gastado ${pesos(t.gastado_centavos)}`;
      const conAlgo = (t: {
        recibido_centavos: number;
        gastado_centavos: number;
      }) => t.recibido_centavos > 0 || t.gastado_centavos > 0;
      apartado('Lo que quedó por inmueble');
      for (const i of resumen.por_inmueble.filter(conAlgo)) {
        renglon(i.direccion, pesos(i.quedo_centavos), { detalle: cuenta(i) });
      }
      apartado('Lo que quedó por mes');
      for (const m of resumen.por_mes.filter(conAlgo)) {
        renglon(
          mesYAnio(new Date(`${m.mes}-01T00:00:00Z`)),
          pesos(m.quedo_centavos),
          { detalle: cuenta(m) },
        );
      }

      const gastos = filasDelAnio(datos).filas.filter((f) => f.dia !== null);
      if (gastos.length === 0) return;
      apartado('Los gastos uno por uno');
      for (const g of gastos) {
        renglon(`${g.categoria}: ${g.en_que}`, pesos(g.gastado_centavos), {
          detalle: [fechaLarga(g.dia!), g.direccion, g.unidad]
            .filter(Boolean)
            .join(' · '),
        });
      }
    },
  );
}
