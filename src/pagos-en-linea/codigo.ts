import { createHash, randomBytes } from 'node:crypto';

/** 256 bits en base64url: 43 caracteres. */
const FORMATO = /^[A-Za-z0-9_-]{43}$/;

export const codigoNuevo = (): string => randomBytes(32).toString('base64url');

/** Lo único que se guarda del código; null si ni siquiera tiene su forma. */
export const huellaDe = (codigo: unknown): string | null =>
  typeof codigo === 'string' && FORMATO.test(codigo)
    ? createHash('sha256').update(codigo).digest('hex')
    : null;
