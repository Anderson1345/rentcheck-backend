/** Lo que no puede ir en un texto que ve cualquiera (R16). */
export const DATOS_EN_TEXTO = [
  'CELULAR',
  'CORREO',
  'WEB',
  'DIRECCION',
] as const;
export type DatoEnTexto = (typeof DATOS_EN_TEXTO)[number];

// Todo se busca en el texto ya normalizado: minúsculas, sin tildes, con espacios sencillos y un solo tipo de guion.
// Ninguna expresión lleva repeticiones anidadas que se puedan solapar: los tramos libres tienen tope.

const CORRIDA_DE_DIGITOS = /\d(?:[ .,\-_()/*·•|+]{0,5}\d)*/g;
const MEDIDA =
  /(?<!\d)\d{1,5}(?:[.,]\d{1,2})? ?(?:m2|mts?2?|metros)(?![a-z0-9])/g;
/** Con puntos de miles y en millones: es plata, no parte de un celular. */
const PLATA = /^\d{1,2}(?:[.,]\d{3}){2}[.,]?$/;
const MONTO = /^\d{1,3}(?:[.,]\d{3}){1,2}$/;
/** Un celular o un fijo de Colombia, con o sin indicativo. */
const TELEFONO = /^0{0,2}(?:57)?(?:3\d{9}|60[1-8]\d{7})$/;
const MAXIMO_DE_TELEFONO = 14;
/** Un número corto solo es un teléfono si el texto lo dice. */
const LLAMAR =
  /(?<![a-z])(?:tel(?:efonos?)?|cel(?:ular(?:es)?)?|movil|fijo|whats?app|wsp|wasap|llam[a-z]{1,6})(?![a-z])\D{0,15}(\d(?:[ .\-()]{0,3}\d){6,})/g;

const CORREO = /@ ?[a-z0-9]|(?<![a-z])arroba(?![a-z])/;

const WEB = [
  /https?:/,
  /(?<![a-z0-9])www(?![a-z0-9])/,
  /[a-z0-9] ?\. ?(?:com|net|org)(?![a-z])/,
  /[a-z0-9]\.(?:co|info|io|app|link|site|online|page|xyz|shop|store|ly|gl|ee|bio)(?![a-z])/,
  /(?<![a-z])punto (?:com|co|net|org)(?![a-z])/,
  /(?<![a-z])(?:wa|t)\.me(?![a-z])/,
];

const VIA =
  '(?<![a-z0-9])(?:calle|clle|cll|cl|carrera|cra|crr?|kra?|kr|k|avenida|avda|av|ak|ac|diagonal|diag|dg|transversal|transv|trans|tv|tr|autopista|circular)\\.? ?\\d{1,3}';
const RESTO_DE_VIA =
  '[a-z]?(?![a-z0-9])(?: (?:bis|sur|norte|este|oeste)(?![a-z])){0,3}';
/** «Calle 80» sola sí se puede: hace falta la vía y además el número de la puerta. */
const DIRECCION = [
  new RegExp(`${VIA}[^.#]{0,20}?# ?\\d`),
  new RegExp(`${VIA}[^.#]{0,20}?(?<![a-z])n(?:ro|um|umero)\\.? ?\\d`),
  new RegExp(
    `${VIA}[^.#]{0,20}?(?<![a-z])n(?:o|°)?\\.? ?\\d{1,3}(?: ?[a-z])? ?- ?\\d`,
  ),
  new RegExp(
    `${VIA}${RESTO_DE_VIA}[ ,-]{1,3}\\d{1,3}(?: ?[a-z])? ?- ?\\d{1,3}(?!\\d)`,
  ),
  new RegExp(`${VIA}${RESTO_DE_VIA} \\d{1,3}[a-z]? \\d{1,3}(?![\\d.,])`),
  /# ?\d{1,3}(?: ?[a-z])?(?: (?:bis|sur|norte|este|oeste))? ?- ?\d/,
  /(?<![a-z])(?:manzana|mza?)\.? ?[a-z0-9]{1,3}[ ,]{1,3}(?:casa|cs|lote|lt)\.? ?\d/,
];

const normalizar = (texto: string) =>
  texto
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/\p{Pd}/gu, '-')
    .replace(/\s+/g, ' ')
    .toLowerCase();

const soloDigitos = (texto: string) => texto.replace(/\D/g, '');

/** ¿Algún tramo seguido de la corrida, sin partir un número escrito junto, es un teléfono? */
function hayTelefono(corrida: string): boolean {
  const partes = corrida.split(/[^\d.,]+/);
  for (let desde = 0; desde < partes.length; desde += 1) {
    let digitos = '';
    for (let i = desde; i < partes.length; i += 1) {
      if (PLATA.test(partes[i])) break;
      digitos += soloDigitos(partes[i]);
      if (digitos.length > MAXIMO_DE_TELEFONO) break;
      if (TELEFONO.test(digitos)) return true;
    }
  }
  return false;
}

function traeTelefono(texto: string): boolean {
  const corridas = texto.replace(MEDIDA, ' x ').match(CORRIDA_DE_DIGITOS);
  if (corridas?.some(hayTelefono)) return true;
  for (const [, numero] of texto.matchAll(LLAMAR)) {
    if (!MONTO.test(numero)) return true;
  }
  return false;
}

/**
 * Qué datos trae un texto escrito por una persona. Aguanta trucos simples (espacios o puntos entre los dígitos, «arroba»,
 * «punto com», letras raras), no todos: por eso también se puede reportar un anuncio.
 */
export function datosEnTexto(texto: string): DatoEnTexto[] {
  const limpio = normalizar(texto);
  const trae: Record<DatoEnTexto, boolean> = {
    CELULAR: traeTelefono(limpio),
    CORREO: CORREO.test(limpio),
    WEB: WEB.some((patron) => patron.test(limpio)),
    DIRECCION: DIRECCION.some((patron) => patron.test(limpio)),
  };
  return DATOS_EN_TEXTO.filter((dato) => trae[dato]);
}

/** El barrio, la localidad o la ciudad, que también los escribe una persona: si traen datos, no se muestran. */
export function lugarPublico(texto: string | null): string | null {
  const limpio = texto?.trim();
  return limpio && datosEnTexto(limpio).length === 0 ? limpio : null;
}
