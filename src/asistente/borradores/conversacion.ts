import { ocultarDatosPersonales } from '../herramientas/etiquetas';
import type { TurnoHistorial } from '../prompt-asistente';

/** Lo que una herramienta de borrador puede leer de la conversación (ya sin datos personales). */
export interface Conversacion {
  mensaje: string;
  historial: readonly TurnoHistorial[];
  /** El día de hoy en Bogotá (medianoche UTC). */
  hoy: Date;
}

/** Solo lo que escribió la persona: nunca lo que dijo el asistente. */
export function dichoPorLaPersona(c: Conversacion): string[] {
  return [
    ...c.historial.filter((t) => t.autor === 'USUARIO').map((t) => t.texto),
    c.mensaje,
  ];
}

/** Sin tildes ni mayúsculas. */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Palabras, cifras con su puntuación ("1.200.000") y signos sueltos, sin tildes ni mayúsculas. */
export function palabras(texto: string): string[] {
  return (
    normalizar(texto).match(/\d+(?:[.,'’´]\d+)*|\p{L}+|[^\s\p{L}\d]/gu) ?? []
  );
}

export const MARCA_DATO = '[dato omitido]';

const CORREO = /[^\s@]+@[^\s@]+/g;
/** Un número de 10 dígitos de celular (3xx) o fijo (60x), junto o por partes. */
const TELEFONO =
  /(?<![\w$-]|\$ )(?:\+?57[ -]?)?\(?(?:3\d{2}|60\d)\)?[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2}(?![\w-]|[.,]\d)/g;
/**
 * "cédula de Laura es 52.123.456": la palabra, hasta cinco más sin puntuación, y el número. Cada palabra exige su
 * separador: sin él, un texto largo se puede partir de miles de formas y bloquea el servidor.
 */
const ROTULADO =
  /((?<!\p{L})(?:c[eé]dula|c\.?\s?c\.?|documento|nit|tel[eé]fono|tel|celular|cel|whatsapp|m[oó]vil)(?!\p{L})[\s:.#°]*(?:(?!canon|por|paga|valor|arriendo|desde|hasta)\p{L}{1,20}[\s:.#°]+){0,5})(\+?(?:\d{1,4}(?:[ .-]\d{2,4}(?!\d))+|\d{5,}))/giu;
const NUMERO_LARGO =
  /(?<![\w$-]|[.'’]|\$ )\d+(?:[.'’]\d{3})*(?![\w-]|[.'’]\d)/g;
/** El canon más alto que admite un contrato (`MAX_CENTAVOS_INT`), en pesos: por encima, sin signo, es un documento. */
const MAXIMO_CANON = 21_474_836;

/**
 * El asistente no recibe cédulas, teléfonos ni correos: se quitan del mensaje y del historial ANTES de armar el
 * prompt. Un número suelto que no puede ser un canon ("Laura 52123456") se trata como documento; con "$", "pesos" o
 * "millones" es dinero y se queda.
 */
export function ocultarDatosDelMensaje(texto: string): string {
  return ocultarContacto(texto)
    .replace(ROTULADO, (todo, rotulo: string, dato: string) =>
      /^\d{4}-\d{2}-\d{2}$/.test(dato) ? todo : `${rotulo}${MARCA_DATO}`,
    )
    .replace(NUMERO_LARGO, (n: string, posicion: number, todo: string) => {
      const esDinero = /^\s*(?:pesos|cop|mil)/i.test(
        todo.slice(posicion + n.length),
      );
      return !esDinero && Number(n.replace(/\D/g, '')) > MAXIMO_CANON
        ? MARCA_DATO
        : n;
    });
}

/** Correos y teléfonos: lo que tampoco puede salir en un texto del modelo. */
export function ocultarContacto(texto: string): string {
  return texto.replace(CORREO, MARCA_DATO).replace(TELEFONO, MARCA_DATO);
}

/**
 * Las palabras de `texto` que la persona escribió de verdad, o null si no queda ninguna: el modelo no agrega un
 * apellido ni una forma de pago. Los números se descartan. Con `raiz` basta con que coincida el comienzo
 * ("transferencia" y "me transfiere").
 */
export function soloLoDicho(
  texto: string | null,
  dichos: readonly string[],
  raiz?: number,
): string | null {
  const clave = (p: string) => normalizar(p).slice(0, raiz);
  const dichas = new Set(
    dichos
      .flatMap((d) => palabras(d.replaceAll(MARCA_DATO, ' ')))
      .map((p) => p.slice(0, raiz)),
  );
  const limpio = ocultarDatosPersonales(
    (texto ?? '').replaceAll(MARCA_DATO, ' '),
  );
  const partes: string[] = limpio.match(/\p{L}+/gu) ?? [];
  const quedan = partes.filter((p) => dichas.has(clave(p)));
  return quedan.length ? quedan.join(' ') : null;
}
