import { mesYAnio, montoEnPesos } from '../recibo/formato-recibo';
import { type DatosDelAnio, diaEnTexto } from './armar-resumen';
import { filasDelAnio } from './filas-del-anio';

/** En una hoja de cálculo, un texto que empiece así sería una fórmula. Los signos anchos también cuentan. */
const PARECE_FORMULA = /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/;

function celda(valor: string | number): string {
  if (typeof valor === 'number') {
    return (Number.isInteger(valor) ? `${valor}` : valor.toFixed(2)).replace(
      '.',
      ',',
    );
  }
  const texto = PARECE_FORMULA.test(valor) ? `'${valor}` : valor;
  return /[";,\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

/** Punto y coma y coma decimal: así lo abre en columnas una hoja de cálculo en español de Colombia. */
export const aCsv = (filas: (string | number)[][]): string =>
  `\uFEFF${filas.map((fila) => `${fila.map(celda).join(';')}\r\n`).join('')}`;

/** Una fila por cada cosa y el total al final. Lo que quedó suma lo mismo que el resumen. */
export function csvDelAnio(datos: DatosDelAnio): string {
  const { filas, total } = filasDelAnio(datos);
  const enPesos = (centavos: number) => centavos / 100;
  const valores = (recibido: number, gastado: number) => [
    enPesos(recibido),
    enPesos(gastado),
    enPesos(recibido - gastado),
  ];
  return aCsv([
    [
      'Mes',
      'Día',
      'Inmueble',
      'Unidad',
      'Categoría',
      'En qué',
      'Recibido',
      'Gastado',
      'Lo que quedó',
    ],
    ...filas.map((f) => [
      mesYAnio(f.mes),
      f.dia ? diaEnTexto(f.dia) : '',
      f.direccion,
      f.unidad ?? '',
      f.categoria,
      f.en_que,
      ...valores(f.recibido_centavos, f.gastado_centavos),
    ]),
    [
      `Total de ${datos.rango.desde.getUTCFullYear()}`,
      '',
      '',
      '',
      '',
      '',
      ...valores(total.recibido_centavos, total.gastado_centavos),
    ],
    ...(total.de_prueba_centavos > 0
      ? [
          [
            `Del total recibido, ${montoEnPesos(total.de_prueba_centavos)} es de prueba: no entró plata de verdad.`,
          ],
        ]
      : []),
  ]);
}
