import { createHash, randomInt } from 'node:crypto';
import { ALFABETO_CODIGO } from '../common/utils/codigo-acceso';

const PREFIJO = 'AY';
const LARGO = 16;
const FORMATO = new RegExp(`^[${ALFABETO_CODIGO}]{${LARGO}}$`);

/** `AY-XXXX-XXXX-XXXX-XXXX`: 80 bits, para que la huella guardada no se pueda devolver probando, y que se pueda dictar. */
export function generarCodigoDeAyuda(): string {
  const letras = Array.from(
    { length: LARGO },
    () => ALFABETO_CODIGO[randomInt(ALFABETO_CODIGO.length)],
  ).join('');
  return [PREFIJO, ...letras.match(/.{4}/g)!].join('-');
}

/** Lo único que se guarda. null si no tiene forma de código; se admite sin guiones, con espacios y en minúsculas. */
export function huellaDeAyuda(escrito: string): string | null {
  const letras = escrito
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(new RegExp(`^${PREFIJO}(?=.{${LARGO}}$)`), '');
  return FORMATO.test(letras)
    ? createHash('sha256').update(letras).digest('hex')
    : null;
}
