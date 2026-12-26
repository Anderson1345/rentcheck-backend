import { inflateSync } from 'zlib';

// Un lector mínimo de códigos QR (ISO/IEC 18004): encuentra los cuadros negros que dibuja un PDF y saca el texto de ahí. No
// usa nada de `qr.util` ni de la librería que hace el código: si el letrero dibuja otra cosa, aquí sale otra cosa.

type Matriz = [number, number, number, number, number, number];
interface Cuadro {
  x: number;
  y: number;
  lado: number;
}

const por = (a: Matriz, b: Matriz): Matriz => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];

/** Los cuadros negros de la página, donde quedan de verdad: con cada `cm` aplicado y la vertical hacia abajo. */
function cuadrosNegros(pdf: Buffer): Cuadro[] {
  const cuadros: Cuadro[] = [];
  for (const [, comprimido] of pdf
    .toString('latin1')
    .matchAll(/stream\r?\n([\s\S]*?)\nendstream/g)) {
    let contenido: string;
    try {
      contenido = inflateSync(Buffer.from(comprimido, 'latin1')).toString(
        'latin1',
      );
    } catch {
      continue;
    }
    let matriz: Matriz = [1, 0, 0, 1, 0, 0];
    let negro = true;
    const guardadas: { matriz: Matriz; negro: boolean }[] = [];
    let pila: number[] = [];
    let trazo: Cuadro[] = [];
    for (const pieza of contenido.split(/\s+/)) {
      const numero = Number(pieza);
      if (pieza !== '' && !Number.isNaN(numero)) {
        pila.push(numero);
        continue;
      }
      if (pieza === 'q') guardadas.push({ matriz, negro });
      if (pieza === 'Q') ({ matriz, negro } = guardadas.pop()!);
      if (pieza === 'cm') matriz = por(pila.slice(-6) as Matriz, matriz);
      if (pieza === 'scn' || pieza === 'rg' || pieza === 'g') {
        negro = pila.every((color) => color === 0);
      }
      if (pieza === 're') {
        const [x, y, ancho] = pila.slice(-4);
        trazo.push({
          x: x * matriz[0] + matriz[4],
          y: -(y * matriz[3] + matriz[5]),
          lado: ancho * matriz[0],
        });
      }
      if (/^(f|F|f\*|B|S|n)$/.test(pieza)) {
        if (negro) cuadros.push(...trazo);
        trazo = [];
      }
      pila = [];
    }
  }
  return cuadros;
}

export interface QrLeido {
  texto: string;
  /** Lo que mide de lado, en puntos (72 por pulgada). */
  lado: number;
}

/** Bloques y bytes de datos de cada bloque, con corrección M, de la versión 1 a la 6. */
const BLOQUES_M = [
  [1, 16],
  [1, 28],
  [1, 44],
  [2, 32],
  [2, 43],
  [4, 27],
];
const MASCARAS: ((f: number, c: number) => boolean)[] = [
  (f, c) => (f + c) % 2 === 0,
  (f) => f % 2 === 0,
  (_f, c) => c % 3 === 0,
  (f, c) => (f + c) % 3 === 0,
  (f, c) => (Math.floor(f / 2) + Math.floor(c / 3)) % 2 === 0,
  (f, c) => ((f * c) % 2) + ((f * c) % 3) === 0,
  (f, c) => (((f * c) % 2) + ((f * c) % 3)) % 2 === 0,
  (f, c) => (((f + c) % 2) + ((f * c) % 3)) % 2 === 0,
];

/** Lee el único código QR del PDF. Lanza si no lo hay o si no se puede leer. */
export function leerQrDelPdf(pdf: Buffer): QrLeido {
  const cuadros = cuadrosNegros(pdf);
  if (cuadros.length === 0) throw new Error('No hay nada dibujado.');
  const izquierda = Math.min(...cuadros.map(({ x }) => x));
  const arriba = Math.min(...cuadros.map(({ y }) => y));
  const [{ lado: medida }] = cuadros;
  // El primer cuadro de búsqueda mide 7 módulos: de ahí sale el tamaño de uno.
  const primera = cuadros
    .filter(({ y }) => Math.abs(y - arriba) < medida / 2)
    .map(({ x }) => x)
    .sort((a, b) => a - b);
  let corrida = 1;
  while (primera[corrida] - primera[corrida - 1] < medida * 1.5) corrida += 1;
  if (corrida !== 7) throw new Error('No hay cuadro de búsqueda.');
  const modulo = (primera[6] - primera[0]) / 6;
  const celdas = cuadros.map(({ x, y }) => [
    Math.round((y - arriba) / modulo),
    Math.round((x - izquierda) / modulo),
  ]);
  const n = Math.max(...celdas.flat()) + 1;
  const version = (n - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 6) {
    throw new Error(`Un QR no mide ${n} módulos.`);
  }
  const oscuro = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  for (const [f, c] of celdas) oscuro[f][c] = true;

  // El formato, al lado del primer cuadro de búsqueda: corrección y máscara.
  const formato =
    [0, 1, 2, 3, 4].reduce((bits, c) => bits * 2 + Number(oscuro[8][c]), 0) ^
    0b10101;
  if (formato >> 3 !== 0b00) throw new Error('No es de corrección M.');
  const tapa = MASCARAS[formato & 0b111];

  const esDeServicio = (f: number, c: number) =>
    (f < 9 && (c < 9 || c >= n - 8)) ||
    (f >= n - 8 && c < 9) ||
    f === 6 ||
    c === 6 ||
    (version > 1 && f >= n - 9 && f <= n - 5 && c >= n - 9 && c <= n - 5);
  const bits: number[] = [];
  let sube = true;
  for (let derecha = n - 1; derecha > 0; derecha -= 2) {
    if (derecha === 6) derecha -= 1;
    for (let i = 0; i < n; i += 1) {
      const f = sube ? n - 1 - i : i;
      for (const c of [derecha, derecha - 1]) {
        if (!esDeServicio(f, c)) bits.push(Number(oscuro[f][c] !== tapa(f, c)));
      }
    }
    sube = !sube;
  }
  const [bloques, largo] = BLOQUES_M[version - 1];
  const byte = (i: number) =>
    parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2);
  // Los bloques van intercalados: el primero de cada uno, el segundo de cada uno...
  const datos = Array.from({ length: bloques }, (_, b) =>
    Array.from({ length: largo }, (__, i) => byte(i * bloques + b)),
  ).flat();
  const seguidos = datos.map((d) => d.toString(2).padStart(8, '0')).join('');
  if (!seguidos.startsWith('0100')) throw new Error('No va en modo de bytes.');
  const cuantos = parseInt(seguidos.slice(4, 12), 2);
  const texto = Buffer.from(
    Array.from({ length: cuantos }, (_, i) =>
      parseInt(seguidos.slice(12 + i * 8, 20 + i * 8), 2),
    ),
  ).toString('utf8');
  return { texto, lado: n * modulo };
}
