import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export const MAXIMO_NOMBRE_CORTO = 80;

/** Texto opcional recortado: en blanco cuenta como no enviado. */
export function TextoOpcional(maximo: number, description?: string) {
  return applyDecorators(
    ApiPropertyOptional({ type: String, maxLength: maximo, description }),
    Transform(({ value }): unknown => {
      if (typeof value !== 'string') return value;
      const recortado = value.trim();
      return recortado === '' ? undefined : recortado;
    }),
    IsOptional(),
    IsString(),
    MaxLength(maximo),
  );
}

/** Quién entregó o quién recibió la plata: a veces es un familiar. */
export function NombreCorto() {
  return TextoOpcional(
    MAXIMO_NOMBRE_CORTO,
    'Opcional: quién entregó o recibió la plata, si no fue la persona del contrato.',
  );
}
