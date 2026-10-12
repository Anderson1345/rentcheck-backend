import { BadRequestException } from '@nestjs/common';

export const LLAVE_BREB_MINIMO = 3;
export const LLAVE_BREB_MAXIMO = 60;

function llaveInvalida(): BadRequestException {
  // El mensaje no repite el valor recibido: la llave no va a respuestas de error ni a logs.
  return new BadRequestException({
    codigo: 'LLAVE_BREB_INVALIDA',
    mensaje: `La llave Bre-B debe tener entre ${LLAVE_BREB_MINIMO} y ${LLAVE_BREB_MAXIMO} caracteres, sin espacios.`,
  });
}

/**
 * Llave Bre-B tal como se guarda (P1-B1): se recorta; `null` o texto vacío la borra (devuelve `null`);
 * con valor debe tener de 3 a 60 caracteres, sin espacios internos ni caracteres de control (ni
 * invisibles como el espacio de ancho cero, que rompen una llave copiada). Si no, 400
 * `LLAVE_BREB_INVALIDA`. La app no valida el formato de cada tipo de llave (celular, correo,
 * documento o alfanumérica): solo que sea un texto copiable.
 */
export function normalizarLlaveBreb(valor: unknown): string | null {
  if (valor === null) {
    return null;
  }
  if (typeof valor !== 'string') {
    throw llaveInvalida();
  }
  const texto = valor.trim();
  if (texto === '') {
    return null;
  }
  const largo = [...texto].length;
  if (
    largo < LLAVE_BREB_MINIMO ||
    largo > LLAVE_BREB_MAXIMO ||
    /[\s\p{Cc}\p{Cf}]/u.test(texto)
  ) {
    throw llaveInvalida();
  }
  return texto;
}
