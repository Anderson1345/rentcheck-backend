import { fechaLarga, mesYAnio } from '../../recibo/formato-recibo';

/** Largo máximo de la etiqueta de un botón. */
export const MAXIMO_ETIQUETA = 40;

const CORREO = /[^\s@]+@[^\s@]+/g;
// Cédulas y celulares: con puntos de miles ("52.123.456") o 6 o más dígitos seguidos. Se salva el consecutivo de
// un recibo o paz y salvo ("PS-000045"), que lo pone el servidor.
const DOCUMENTO =
  /(?<![\d$]|\b(?:R|PS)-)\+?(?:\d{1,3}(?:\.\d{3}){2,}|\d{6,})(?!\d)/g;
// Un teléfono escrito por partes: 8 o más dígitos separados por espacios, guiones o paréntesis. "Apto 302-1204"
// no llega: es el nombre de una unidad.
const TELEFONO = /(?<![\d$-])\+?\(?\d(?:[\s()-]*\d){7,}(?!\d)/g;

/** Quita correos, cédulas y teléfonos de un texto escrito por una persona. */
export function ocultarDatosPersonales(texto: string, marca = ''): string {
  return texto
    .replace(CORREO, marca)
    .replace(DOCUMENTO, marca)
    .replace(TELEFONO, marca)
    .replace(/\s+/g, ' ')
    .trim();
}

/** El primer nombre de una persona, para un botón; null si no hay un nombre. */
export function primerNombre(nombre: string | null): string | null {
  const limpio = ocultarDatosPersonales(nombre ?? '');
  return limpio === '' ? null : limpio.split(' ')[0];
}

/** "2026-11-01" → "noviembre" o "noviembre de 2026". */
export function mesEnTexto(
  periodo: string | null,
  conAnio = false,
): string | null {
  if (!periodo) return null;
  const dia = new Date(`${periodo.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dia.getTime())) return null;
  return conAnio ? mesYAnio(dia) : fechaLarga(dia).split(' ')[2];
}

/** Máximo `maximo` caracteres, cortando entre palabras y con "…" (sin separador colgando). */
export function recortarEtiqueta(
  texto: string,
  maximo = MAXIMO_ETIQUETA,
): string {
  if (texto.length <= maximo) return texto;
  let corte = texto.slice(0, maximo - 1);
  const espacio = corte.lastIndexOf(' ');
  if (texto[maximo - 1] !== ' ' && espacio > maximo / 2) {
    corte = corte.slice(0, espacio);
  }
  // Ni medio par sustituto (emoji) ni un separador al final.
  corte = corte.replace(/[\uD800-\uDBFF]$/, '').replace(/[\s·,.-]+$/, '');
  return `${corte}…`;
}

/** Une las partes que existan con " · ". */
export function unirPartes(...partes: (string | null | undefined)[]): string {
  return partes.filter((p): p is string => Boolean(p)).join(' · ');
}

const llave = (etiqueta: string) => etiqueta.toLocaleLowerCase('es');

/**
 * Una etiqueta por botón, todas distintas. Cada botón trae sus variantes, de la más corta a la más precisa; solo
 * los que chocan pasan a la siguiente. Si se acaban, se numeran.
 */
export function etiquetasDistintas(variantes: readonly string[][]): string[] {
  const opciones = variantes.map((v) =>
    v.map((e) => recortarEtiqueta(ocultarDatosPersonales(e))),
  );
  const nivel = opciones.map(() => 0);
  const actual = () => opciones.map((o, i) => o[nivel[i]] ?? '');
  for (;;) {
    const etiquetas = actual();
    const veces = new Map<string, number>();
    for (const e of etiquetas)
      veces.set(llave(e), (veces.get(llave(e)) ?? 0) + 1);
    let cambio = false;
    etiquetas.forEach((e, i) => {
      if (veces.get(llave(e))! > 1 && nivel[i] < opciones[i].length - 1) {
        nivel[i] += 1;
        cambio = true;
      }
    });
    if (!cambio) return numerarRepetidas(etiquetas);
  }
}

/** Último recurso para etiquetas iguales: "… (2)", "… (3)". */
export function numerarRepetidas(etiquetas: readonly string[]): string[] {
  const usadas = new Set<string>();
  return etiquetas.map((etiqueta) => {
    let unica = etiqueta;
    for (let n = 2; usadas.has(llave(unica)); n += 1) {
      const sufijo = ` (${n})`;
      unica = `${recortarEtiqueta(etiqueta, MAXIMO_ETIQUETA - sufijo.length)}${sufijo}`;
    }
    usadas.add(llave(unica));
    return unica;
  });
}
