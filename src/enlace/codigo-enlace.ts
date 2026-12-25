import { createHash, randomBytes } from 'node:crypto';

/** 256 bits en base64url: 43 caracteres. */
const FORMATO = /^[A-Za-z0-9_-]{43}$/;

export function generarCodigoDeEnlace(): string {
  return randomBytes(32).toString('base64url');
}

/** Lo único que se guarda de un código. null si ni siquiera tiene su forma. */
export function huellaDeCodigo(codigo: string): string | null {
  return FORMATO.test(codigo)
    ? createHash('sha256').update(codigo).digest('hex')
    : null;
}
