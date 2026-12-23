import { palabras } from './conversacion';

// Montos que escribió la persona, para comprobar el canon de un borrador (IA2-B2). Entiende más formas que el filtro
// de la respuesta («un millón doscientos mil», «1 millón 200»), que sigue igual de estricto.

const SIMPLES = new Map(
  Object.entries({
    un: 1,
    uno: 1,
    una: 1,
    dos: 2,
    tres: 3,
    cuatro: 4,
    cinco: 5,
    seis: 6,
    siete: 7,
    ocho: 8,
    nueve: 9,
    diez: 10,
    once: 11,
    doce: 12,
    trece: 13,
    catorce: 14,
    quince: 15,
    dieciseis: 16,
    diecisiete: 17,
    dieciocho: 18,
    diecinueve: 19,
    veinte: 20,
    veintiun: 21,
    veintiuno: 21,
    veintidos: 22,
    veintitres: 23,
    veinticuatro: 24,
    veinticinco: 25,
    veintiseis: 26,
    veintisiete: 27,
    veintiocho: 28,
    veintinueve: 29,
  }),
);
const DECENAS = new Map(
  Object.entries({
    treinta: 30,
    cuarenta: 40,
    cincuenta: 50,
    sesenta: 60,
    setenta: 70,
    ochenta: 80,
    noventa: 90,
  }),
);
const CENTENAS = new Map(
  Object.entries({
    cien: 100,
    ciento: 100,
    doscientos: 200,
    trescientos: 300,
    cuatrocientos: 400,
    quinientos: 500,
    seiscientos: 600,
    setecientos: 700,
    ochocientos: 800,
    novecientos: 900,
  }),
);

/** Un número suelto menor que esto es una unidad, un día o un año, no un canon. */
const MINIMO_SUELTO = 10_000;
const MINIMO_CON_SIGNO = 1_000;

interface Leido {
  valor: number;
  /** Índice de la ficha que sigue. */
  sigue: number;
}

const esMillon = (ficha?: string) => ficha === 'millon' || ficha === 'millones';

/** "1.200.000", "1'200.000", "1,200,000", "1.200.000,00", "1,2" o "1200000". */
function leerCifra(ficha: string): number | null {
  if (/^\d{1,3}(?:[.'’´]\d{3})+(?:,\d{1,2})?$/.test(ficha)) {
    return Number(ficha.replace(/,\d+$/, '').replace(/\D/g, ''));
  }
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(ficha)) {
    return Number(ficha.replace(/\.\d+$/, '').replace(/\D/g, ''));
  }
  if (/^\d+(?:[.,]\d{1,2})?$/.test(ficha)) {
    return Number(ficha.replace(',', '.'));
  }
  return null;
}

/** Una cifra, o un número menor que mil en palabras ("doscientos treinta y cinco"). */
function leerNumero(fichas: readonly string[], i: number): Leido | null {
  if (/^\d/.test(fichas[i] ?? '')) {
    const valor = leerCifra(fichas[i]);
    return valor === null ? null : { valor, sigue: i + 1 };
  }
  let valor = 0;
  let sigue = i;
  const sumar = (tabla: ReadonlyMap<string, number>): boolean => {
    const n = tabla.get(fichas[sigue]);
    if (n === undefined) return false;
    valor += n;
    sigue += 1;
    return true;
  };
  sumar(CENTENAS);
  if (sumar(DECENAS)) {
    const unidad = SIMPLES.get(fichas[sigue + 1]);
    if (fichas[sigue] === 'y' && unidad !== undefined && unidad < 10) {
      valor += unidad;
      sigue += 2;
    }
  } else {
    sumar(SIMPLES);
  }
  return sigue === i ? null : { valor, sigue };
}

const esCentenar = (n: number) => Number.isInteger(n) && n >= 100 && n < 1000;

/** Lo que sigue a "N millones": "200 mil", "200.000", "doscientos" (= 200 mil) o "y medio". */
function leerResto(fichas: readonly string[], i: number): Leido {
  if (fichas[i] === 'y' && fichas[i + 1] === 'medio') {
    return { valor: 500_000, sigue: i + 2 };
  }
  const n = leerNumero(fichas, fichas[i] === 'y' ? i + 1 : i);
  if (n && fichas[n.sigue] === 'mil') return leerMiles(fichas, n);
  if (n && n.valor >= 1000 && n.valor < 1_000_000) return n;
  if (n && esCentenar(n.valor)) {
    return { valor: n.valor * 1000, sigue: n.sigue };
  }
  return { valor: 0, sigue: i };
}

/** "N mil" y, si sigue, "quinientos". */
function leerMiles(fichas: readonly string[], n: Leido): Leido {
  const cola = leerNumero(fichas, n.sigue + 1);
  return cola && esCentenar(cola.valor)
    ? { valor: n.valor * 1000 + cola.valor, sigue: cola.sigue }
    : { valor: n.valor * 1000, sigue: n.sigue + 1 };
}

function leerMonto(fichas: readonly string[], i: number): Leido | null {
  let n = leerNumero(fichas, i);
  if (!n && fichas[i] === 'medio') n = { valor: 0.5, sigue: i + 1 };
  // "Millón doscientos mil", "mil quinientos": sin el "un" delante.
  if (!n && (esMillon(fichas[i]) || fichas[i] === 'mil')) {
    n = { valor: 1, sigue: i };
  }
  if (!n) return null;
  if (esMillon(fichas[n.sigue])) {
    const resto = leerResto(fichas, n.sigue + 1);
    return { valor: n.valor * 1e6 + resto.valor, sigue: resto.sigue };
  }
  if (fichas[n.sigue] === 'mil' && n.valor < 1000) return leerMiles(fichas, n);
  return n;
}

/** Los valores, en pesos enteros, de todos los montos de un texto. */
export function montosEscritos(texto: string): Set<number> {
  const fichas = palabras(texto);
  const montos = new Set<number>();
  for (let i = 0; i < fichas.length;) {
    const monto = leerMonto(fichas, i);
    if (!monto) {
      i += 1;
      continue;
    }
    const minimo = fichas[i - 1] === '$' ? MINIMO_CON_SIGNO : MINIMO_SUELTO;
    const valor = Math.round(monto.valor);
    if (valor >= minimo) montos.add(valor);
    i = monto.sigue;
  }
  return montos;
}
