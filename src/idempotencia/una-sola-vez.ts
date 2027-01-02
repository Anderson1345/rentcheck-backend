import { applyDecorators } from '@nestjs/common';
import {
  ApiHeader,
  ApiConflictResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';

/** Lo que dice Swagger de una ruta que se puede repetir sin dejar dos. `otros`: los demás 409 de la ruta. */
export const ApiUnaSolaVez = (devuelve: string, otros = '') =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description: `Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido devuelve ${devuelve} con \`Idempotent-Replayed: true\`. Con otro formato, 400 IDEMPOTENCY_KEY_INVALIDA.`,
    }),
    ApiConflictResponse({
      description: `${otros}SOLICITUD_EN_PROCESO: la misma petición todavía se está guardando.`,
    }),
    ApiUnprocessableEntityResponse({
      description:
        'IDEMPOTENCY_KEY_REUTILIZADA: la clave ya se usó con otro contenido.',
    }),
  );

export function conAvisoDeRepetido<T>(
  respuesta: Response,
  { valor, repetido }: { valor: T; repetido: boolean },
): T {
  if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
  return valor;
}
