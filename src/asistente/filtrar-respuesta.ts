/** Lo que se muestra cuando la respuesta trae cifras que el servidor no puede respaldar. */
export const TEXTO_CIFRAS_NO_VERIFICADAS =
  'No pude confirmar las cifras con certeza. Abre la pantalla correspondiente para verlas.';

export const MAXIMO_CARACTERES_RESPUESTA = 1500;
const ENLACE_OMITIDO = '[enlace omitido]';

// http(s)://… o www.… (sin llevarse la puntuación final) y dominios sin esquema con extensiones comunes.
const URL_REGEX =
  /(?:https?:\/\/|www\.)[^\s<>"')\]]*[^\s<>"')\].,;:!?]|\b(?:[a-z0-9-]+\.)+(?:com|co|org|net|gov|edu|app|io|me|info)\b(?:\/[^\s<>"')\]]*[^\s<>"')\].,;:!?])?/gi;

// "$1.234.567", "$ 800.000", "-$2.000", "$1.500,50" y "$1500000" (esta última no coincidirá con ningún *_cop).
const CIFRA_REGEX = /-?\$\s?\d+(?:\.\d{3})*(?:,\d{1,2})?/g;

/** Las URLs nunca llegan escritas por el modelo: los enlaces solo salen como acciones del servidor. */
export function reemplazarUrls(texto: string): string {
  return texto.replace(URL_REGEX, ENLACE_OMITIDO);
}

/** Cifras de dinero con "$" de un texto, sin espacios. */
export function extraerCifras(texto: string): string[] {
  return Array.from(texto.matchAll(CIFRA_REGEX), (m) =>
    m[0].replace(/\s+/g, ''),
  );
}

function recogerCifrasCop(valor: unknown, destino: Set<string>): void {
  if (Array.isArray(valor)) {
    for (const item of valor) recogerCifrasCop(item, destino);
    return;
  }
  if (typeof valor !== 'object' || valor === null) return;
  for (const [clave, contenido] of Object.entries(valor)) {
    if (clave.endsWith('_cop') && typeof contenido === 'string') {
      for (const cifra of extraerCifras(contenido)) destino.add(cifra);
    } else {
      recogerCifrasCop(contenido, destino);
    }
  }
}

/**
 * Las únicas cifras que una respuesta puede traer: los campos `*_cop` de los resultados de ESTE mensaje y
 * lo que escribió la persona en su mensaje. Cualquier otra (calculada, inventada o de memoria) no vale.
 */
export function cifrasPermitidas(
  resultados: readonly unknown[],
  mensajeUsuario: string,
): Set<string> {
  const permitidas = new Set<string>(extraerCifras(mensajeUsuario));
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
}

export interface SalidaFiltro {
  /** Sin URLs y recortado. */
  texto: string;
  /** Cifras de la respuesta que no aparecen en los *_cop ni en el mensaje del usuario. */
  cifrasInvalidas: string[];
}

export function filtrarRespuesta(entrada: EntradaFiltro): SalidaFiltro {
  const sinUrls = reemplazarUrls(entrada.texto);
  const permitidas = cifrasPermitidas(
    entrada.resultados,
    entrada.mensajeUsuario,
  );
  const invalidas = [
    ...new Set(extraerCifras(sinUrls).filter((c) => !permitidas.has(c))),
  ];
  return { texto: recortar(sinUrls), cifrasInvalidas: invalidas };
}
