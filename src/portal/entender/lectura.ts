import { lemaDe, type Lema, numeroEnPalabra } from './vocabulario';

/** Una palabra, un número o un signo de lo que escribió la persona. */
export interface Palabra {
  /** Sin tildes y en minúsculas. */
  texto: string;
  lema: Lema | null;
  /** Dónde está en el original. */
  inicio: number;
  fin: number;
  /** Ya se entendió. */
  usada: boolean;
}

/** Los números van con sus puntos: cada uno exige un dígito después, así que no hay forma de partirlo de dos maneras. */
const TROZO = /\d+(?:[.,'’´]\d+)*|[\p{L}\p{M}]+|\n|[^\s]/gu;
const NUMERO = /^\d/;
const SEPARADOR = /^(?:[.,;:()/\n!?¡¿]|pero|aunque|porque|ademas|mientras)$/;

const sinTildes = (trozo: string) =>
  trozo.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Solo las palabras y los números, sin buscar qué quieren decir. */
export const partir = (texto: string): string[] =>
  (texto.match(TROZO) ?? [])
    .map(sinTildes)
    .filter((trozo) => /[\p{L}\d]/u.test(trozo));

export function leerPalabras(original: string): Palabra[] {
  return Array.from(original.matchAll(TROZO), (trozo) => {
    const texto = sinTildes(trozo[0]);
    return {
      texto,
      lema: lemaDe(texto),
      inicio: trozo.index,
      fin: trozo.index + trozo[0].length,
      usada: false,
    };
  });
}

export const esSeparador = (palabra: Palabra | undefined): boolean =>
  palabra === undefined || SEPARADOR.test(palabra.texto);
export const esNumero = (palabra: Palabra | undefined): boolean =>
  palabra !== undefined &&
  (NUMERO.test(palabra.texto) || numeroEnPalabra(palabra.texto) !== null);

interface Numero {
  valor: number;
  /** El índice que sigue. */
  sigue: number;
  /** Con dígitos: tal vez es una cantidad completa («1.500.000»). */
  conDigitos: boolean;
}

const ENTERO = /^\d+$/;
const CON_MILES = /^\d{1,3}(?:[.,'’´]\d{3})+$/;
const CON_DECIMALES = /^\d{1,3}[.,]\d{1,2}$/;

/** El número que empieza en `i`, en dígitos o en palabras («ochocientos cincuenta»); null si no hay. */
export function leerNumero(p: readonly Palabra[], i: number): Numero | null {
  const texto = p[i]?.texto;
  if (texto === undefined) return null;
  if (NUMERO.test(texto)) {
    const valor = ENTERO.test(texto)
      ? Number(texto)
      : CON_MILES.test(texto)
        ? Number(texto.replace(/\D/g, ''))
        : CON_DECIMALES.test(texto)
          ? Number(texto.replace(',', '.'))
          : null;
    return valor === null ? null : { valor, sigue: i + 1, conDigitos: true };
  }
  let valor = 0;
  // Lo que se suma tiene que ser cada vez más chico: «ochocientos cincuenta y dos», pero no «dos tres».
  let cabe = 1_000;
  let j = i;
  for (;;) {
    const conY = valor >= 30 && valor % 10 === 0 && p[j]?.texto === 'y';
    const uno = numeroEnPalabra(p[conY ? j + 1 : j]?.texto ?? '');
    if (uno === null || uno >= cabe || (conY && uno > 9)) break;
    valor += uno;
    cabe = uno >= 100 ? 100 : uno >= 20 ? 10 : 0;
    j += conY ? 2 : 1;
  }
  return j === i ? null : { valor, sigue: j, conDigitos: false };
}

export interface Monto {
  pesos: number;
  desde: number;
  sigue: number;
}

const MILLON = 1_000_000;
/** Menos que esto no es un arriendo, y más tampoco. */
const MINIMO_DE_UN_MONTO = 50_000;
const MAXIMO_DE_UN_MONTO = 10_000 * MILLON;
/** Sin «mil» ni «millones», un número tiene que ser así de grande para ser plata. */
const MINIMO_SIN_DECIR_CUANTO = 100_000;
/** Un número suelto más grande que esto es una cédula o un celular, salvo que traiga «$» o «pesos». */
const MAXIMO_SIN_DECIR_QUE_ES_PLATA = 21_474_836;
const MEDIDA = /^(?:m|m2|mt|mts|metros?|2|²)$/;

/** «m» es millones en «1.5M», y metros en «60 m2». */
const esMillon = (p: readonly Palabra[], i: number, cuantos: number) =>
  p[i]?.lema === 'MILLON' ||
  (/^mm?$/.test(p[i]?.texto ?? '') &&
    cuantos < 10 &&
    !MEDIDA.test(p[i + 1]?.texto ?? ''));
const esMil = (p: readonly Palabra[], i: number) => p[i]?.lema === 'MIL';

/** La plata que empieza en `i`: «1.500.000», «dos millones», «800 mil», «millón y medio», «un millón doscientos». */
export function leerMonto(p: readonly Palabra[], i: number): Monto | null {
  const n0 = p[i]?.texto === '$' ? i + 1 : i;
  const listo = (pesos: number, sigue: number): Monto | null =>
    pesos >= MINIMO_DE_UN_MONTO && pesos <= MAXIMO_DE_UN_MONTO
      ? {
          pesos: Math.round(pesos),
          desde: i,
          sigue: /^(?:pesos|cop)$/.test(p[sigue]?.texto ?? '')
            ? sigue + 1
            : sigue,
        }
      : null;
  if (p[n0]?.texto === 'medio' && p[n0 + 1]?.lema === 'MILLON') {
    return listo(MILLON / 2, n0 + 2);
  }
  const n =
    leerNumero(p, n0) ??
    // «millón y medio»
    (p[n0]?.texto === 'millon'
      ? { valor: 1, sigue: n0, conDigitos: false }
      : null);
  if (!n) return null;
  let j = n.sigue;
  if (esMillon(p, j, n.valor)) {
    const millones = n.valor * MILLON;
    j += 1;
    if (p[j]?.texto === 'y' && p[j + 1]?.texto === 'medio') {
      return listo(millones + MILLON / 2, j + 2);
    }
    const mas = leerNumero(p, p[j]?.texto === 'y' ? j + 1 : j);
    if (mas && mas.valor < 1_000) {
      if (esMil(p, mas.sigue)) {
        return listo(millones + mas.valor * 1_000, mas.sigue + 1);
      }
      // «un millón doscientos»: nadie dice así los metros ni las habitaciones.
      const siguiente = p[mas.sigue];
      if (
        mas.valor >= 100 &&
        mas.valor % 50 === 0 &&
        (siguiente === undefined ||
          (!MEDIDA.test(siguiente.texto) && siguiente.lema === null))
      ) {
        return listo(millones + mas.valor * 1_000, mas.sigue);
      }
    }
    return listo(millones, j);
  }
  if (esMil(p, j)) {
    const mas = leerNumero(p, j + 1);
    return mas && mas.valor >= 100 && mas.valor < 1_000 && !mas.conDigitos
      ? listo(n.valor * 1_000 + mas.valor, mas.sigue)
      : listo(n.valor * 1_000, j + 1);
  }
  const esPlata = n0 > i || /^(?:pesos|cop)$/.test(p[j]?.texto ?? '');
  return n.conDigitos &&
    n.valor >= MINIMO_SIN_DECIR_CUANTO &&
    (esPlata || n.valor <= MAXIMO_SIN_DECIR_QUE_ES_PLATA)
    ? listo(n.valor, j)
    : null;
}

/** Para qué dijo un valor. */
export type PapelDelMonto = 'MAXIMO' | 'SIN_DECIR' | 'NO_ES_MAXIMO';

const ANTES_ES_MAXIMO =
  /(?:hasta|maxim[oa]|tope|mucho|presupuesto|no mas de|no (?:pase|pasen|suba|supere|exceda|valga|cueste|sea)(?: mas)?|menos de|debajo de|menor a)(?: es| son| de| los| unos| por| a| :){0,2}$/;
const ANTES_NO_ES_MAXIMO =
  /(?:desde|minim[oa]|al menos|por lo menos|partir de|mas de|mayor a|arriba de|encima de|superior a|no menos de|no baje|administracion|servicios|deposito|fianza)(?: es| son| de| los| unos| por| :){0,2}$/;
const DE_LO_QUE_GANA =
  /(?:^| )(?:gano|ganamos|gana|ingresos?|sueldos?|salarios?|devengo)(?: |$)/;
const DESPUES_NO_ES_MAXIMO =
  /^(?:minimo|(?:de|por|para)(?: la| el| los)? (?:administracion|servicios|deposito|fianza|sueldo|salario|ingresos?)|de(?: la| el)? (?:sueldo|salario))/;

/** Lo que rodea a un trozo, sin pasar de la coma. */
export function alrededor(
  p: readonly Palabra[],
  desde: number,
  sigue: number,
  cuantas = 6,
): { antes: string; despues: string } {
  let a = desde;
  while (a > 0 && desde - a < cuantas && !esSeparadorDeFrase(p[a - 1])) a -= 1;
  let b = sigue;
  while (b < p.length && b - sigue < cuantas && !esSeparador(p[b])) b += 1;
  const unir = (trozo: readonly Palabra[]) =>
    trozo.map(({ texto }) => texto).join(' ');
  return { antes: unir(p.slice(a, desde)), despues: unir(p.slice(sigue, b)) };
}
/** «Presupuesto: 2 millones» es una sola frase. */
const esSeparadorDeFrase = (palabra: Palabra) =>
  palabra.texto !== ':' && esSeparador(palabra);

export function papelDelMonto(
  p: readonly Palabra[],
  { desde, sigue }: Pick<Monto, 'desde' | 'sigue'>,
): PapelDelMonto {
  const { antes, despues } = alrededor(p, desde, sigue);
  // «No más de» también termina en «más de»: lo de «máximo» se mira primero.
  if (DE_LO_QUE_GANA.test(antes)) return 'NO_ES_MAXIMO';
  if (ANTES_ES_MAXIMO.test(antes)) return 'MAXIMO';
  if (ANTES_NO_ES_MAXIMO.test(antes) || DESPUES_NO_ES_MAXIMO.test(despues)) {
    return 'NO_ES_MAXIMO';
  }
  return /^(?:como |de )?(?:maximo|tope|mucho)/.test(despues)
    ? 'MAXIMO'
    : 'SIN_DECIR';
}

/** «Entre 1 y 2 millones», «de 800 mil a 1 millón», «1-2 millones»: el mayor. Null si en `i` no empieza un rango. */
export function leerRango(p: readonly Palabra[], i: number): Monto | null {
  const primero = leerMonto(p, i);
  const suelto = primero ? null : leerNumero(p, i);
  const fin = primero?.sigue ?? suelto?.sigue;
  if (fin === undefined) return null;
  const enlace = p[fin]?.texto ?? '';
  const trasEntre = p[i - 1]?.texto === 'entre';
  if (!/^(?:a|o|-|hasta)$/.test(enlace) && !(enlace === 'y' && trasEntre)) {
    return null;
  }
  const segundo = leerMonto(p, fin + 1);
  if (!segundo) return null;
  // «Piso 2 o 3 millones» no es un rango: un número suelto va detrás de «entre» o «de», o al principio.
  if (suelto) {
    const antes = p[i - 1];
    const suelta =
      esSeparador(antes) || /^(?:entre|de|desde|unos|\$)$/.test(antes.texto);
    if (!suelta || suelto.valor >= 1_000) return null;
  }
  return primero && primero.pesos > segundo.pesos
    ? { ...primero, sigue: segundo.sigue }
    : { ...segundo, desde: i };
}
