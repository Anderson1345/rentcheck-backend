/** Lo que se muestra cuando la respuesta trae cifras que el servidor no puede respaldar. */
export const TEXTO_CIFRAS_NO_VERIFICADAS =
  'No pude confirmar las cifras con certeza. Abre la pantalla correspondiente para verlas.';

export const MAXIMO_CARACTERES_RESPUESTA = 1500;
const ENLACE_OMITIDO = '[enlace omitido]';

// http(s)://… o www.… (sin llevarse la puntuación final) y dominios sin esquema con extensiones comunes.
const URL_REGEX =
  /(?:https?:\/\/|www\.)[^\s<>"')\]]*[^\s<>"')\].,;:!?]|\b(?:[a-z0-9-]+\.)+(?:com|co|org|net|gov|edu|app|io|me|info)\b(?:\/[^\s<>"')\]]*[^\s<>"')\].,;:!?])?/gi;

/** Las URLs nunca llegan escritas por el modelo: los enlaces solo salen como acciones del servidor. */
export function reemplazarUrls(texto: string): string {
  return texto.replace(URL_REGEX, ENLACE_OMITIDO);
}

/**
 * Cifras de dinero que el verificador reconoce en la respuesta del modelo (se comparan por VALOR en pesos
 * enteros, nunca por texto):
 *  - con signo pesos: "$1.234.567", "$ 800.000", "-$2.000", "$1.500,50", "$1500000";
 *  - con puntos de miles sin signo: "1.500.000", "800.000 pesos", "COP 1.500.000";
 *  - 4 o más dígitos con "pesos" o "COP": "1500000 pesos", "2500 COP", "COP 900000";
 *  - "N millón/millones" y "N mil" con N numérico: "1,5 millones", "800 mil".
 * NO son cifras: años, fechas, porcentajes, números de menos de 4 dígitos sin "$", ni números de artículos o
 * numerales de ley.
 *
 * LÍMITES CONOCIDOS (no se detectan): montos escritos en palabras ("un millón quinientos mil"), números de
 * 4 o más dígitos sin puntos y sin "pesos"/"COP" ("1500000"), y "N millones N mil" (se evalúan por separado,
 * así que una suma así se marca como no respaldada). Un número con puntos de miles que no es dinero
 * ("10.000 habitantes") se trata como dinero: el modelo no debería escribirlo en esta app.
 */
const NUMERO = String.raw`\d+(?:[.,]\d+)?`;
const SUFIJO_PESOS = String.raw`(?:\s*(?:pesos|COP)\b)?`;
const MONTO_REGEX = new RegExp(
  [
    // Con signo pesos.
    String.raw`(?:\bCOP\s*)?-?\$\s?\d+(?:\.\d{3})*(?:,\d{1,2})?${SUFIJO_PESOS}`,
    // N millón / N millones.
    String.raw`(?<![\w.,])${NUMERO}\s*mill(?:ó|o)n(?:es)?\b${SUFIJO_PESOS}`,
    // N mil.
    String.raw`(?<![\w.,])${NUMERO}\s*mil\b${SUFIJO_PESOS}`,
    // Puntos de miles sin signo.
    String.raw`(?:\bCOP\s*)?(?<![\w.,])\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?${SUFIJO_PESOS}`,
    // 4 o más dígitos seguidos de "pesos" o "COP".
    String.raw`(?<![\w.,])\d{4,}(?:,\d{1,2})?\s*(?:pesos|COP)\b`,
    // "COP" seguido de 4 o más dígitos.
    String.raw`\bCOP\s*\d{4,}(?:,\d{1,2})?`,
  ].join('|'),
  'giu',
);

/** "1.500" → 1500; "1,5" → 1.5; "1.5" → 1.5; "800" → 800. */
function numeroEs(texto: string): number {
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(texto)) {
    return Number(texto.replace(/\./g, '').replace(',', '.'));
  }
  if (/^\d+,\d+$/.test(texto)) return Number(texto.replace(',', '.'));
  return Number(texto);
}

/** Pesos enteros de un monto escrito como se escribió: se ignoran los centavos y el signo. */
function pesosDe(monto: string): number {
  const limpio = monto.replace(/\b(?:pesos|COP)\b/gi, '');
  const numero = /\d[\d.,]*/.exec(limpio)?.[0] ?? '';
  if (/mill(?:ó|o)n/i.test(limpio)) return Math.round(numeroEs(numero) * 1e6);
  if (/\bmil\b/i.test(limpio)) return Math.round(numeroEs(numero) * 1e3);
  return Number(numero.replace(/,\d{1,2}$/, '').replace(/\./g, ''));
}

export interface MontoDetectado {
  /** Como aparece en el texto (sin espacios después del "$"). */
  texto: string;
  /** Valor en pesos enteros. */
  pesos: number;
}

/** Todas las cifras de dinero de un texto, con su valor en pesos enteros. */
export function extraerMontos(texto: string): MontoDetectado[] {
  return Array.from(texto.matchAll(MONTO_REGEX), (m) => ({
    texto: m[0].replace(/\$\s+/g, '$').replace(/\s+/g, ' ').trim(),
    pesos: pesosDe(m[0]),
  })).filter((m) => Number.isSafeInteger(m.pesos));
}

/** Cifras de dinero de un texto, como se escribieron. */
export function extraerCifras(texto: string): string[] {
  return extraerMontos(texto).map((m) => m.texto);
}

function recogerCifrasCop(valor: unknown, destino: Set<number>): void {
  if (Array.isArray(valor)) {
    for (const item of valor) recogerCifrasCop(item, destino);
    return;
  }
  if (typeof valor !== 'object' || valor === null) return;
  for (const [clave, contenido] of Object.entries(valor)) {
    if (clave.endsWith('_cop') && typeof contenido === 'string') {
      for (const monto of extraerMontos(contenido)) destino.add(monto.pesos);
    } else {
      recogerCifrasCop(contenido, destino);
    }
  }
}

/**
 * Los únicos valores (en pesos enteros) que una respuesta puede traer: los campos `*_cop` de los resultados
 * (y del RESUMEN_INICIAL) de ESTE mensaje y lo que escribió la persona en su mensaje actual. Cualquier otra (calculada, inventada o
 * de memoria) no vale, se escriba como se escriba ("$1.500.000", "1.500.000 pesos" y "1,5 millones" son lo
 * mismo).
 */
export function cifrasPermitidas(
  resultados: readonly unknown[],
  mensajeUsuario: string,
): Set<number> {
  const permitidas = new Set<number>(
    extraerMontos(mensajeUsuario).map((m) => m.pesos),
  );
  for (const resultado of resultados) recogerCifrasCop(resultado, permitidas);
  return permitidas;
}

export function recortar(
  texto: string,
  maximo = MAXIMO_CARACTERES_RESPUESTA,
): string {
  return texto.length <= maximo ? texto : texto.slice(0, maximo).trimEnd();
}

export interface EntradaFiltro {
  texto: string;
  /** Los resultados de herramientas de ESTE mensaje (`{ ok, datos }`). */
  resultados: readonly unknown[];
  mensajeUsuario: string;
  /** RESUMEN_INICIAL tal como lo vio el modelo: sus *_cop también valen. */
  precarga?: unknown;
}

export interface SalidaFiltro {
  /** Sin URLs y recortado. */
  texto: string;
  /** Cifras de la respuesta cuyo VALOR no está en los *_cop ni en el mensaje del usuario (como se escribieron). */
  cifrasInvalidas: string[];
}

export function filtrarRespuesta(entrada: EntradaFiltro): SalidaFiltro {
  const sinUrls = reemplazarUrls(entrada.texto);
  const permitidas = cifrasPermitidas(
    [...entrada.resultados, entrada.precarga],
    entrada.mensajeUsuario,
  );
  const invalidas = [
    ...new Set(
      extraerMontos(sinUrls)
        .filter((m) => !permitidas.has(m.pesos))
        .map((m) => m.texto),
    ),
  ];
  return { texto: recortar(sinUrls), cifrasInvalidas: invalidas };
}
