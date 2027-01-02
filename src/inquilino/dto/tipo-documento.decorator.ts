import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TipoDocumentoIdentidad } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';

const ENUM = {
  enum: TipoDocumentoIdentidad,
  enumName: 'TipoDocumentoIdentidad',
} as const;

/** `tipo_documento` en un cuerpo: siempre opcional (BK4 J5). */
export const TipoDocumentoOpcional = (
  sinEl = 'Sin él, el número se lee como cédula de ciudadanía (CC) y se valida como siempre.',
): PropertyDecorator =>
  applyDecorators(
    IsOptional(),
    IsEnum(TipoDocumentoIdentidad),
    ApiPropertyOptional({
      ...ENUM,
      description: `Qué documento es \`cedula\`. ${sinEl} Con él se valida según el tipo (400 DOCUMENTO_INVALIDO): CC, CE y PPT solo números; PASAPORTE letras y números; NIT con guion y su dígito de verificación.`,
    }),
  );

/** `tipo_documento` en una respuesta, al lado de `cedula`. */
export const QueDocumentoEs = (): PropertyDecorator =>
  ApiProperty({
    ...ENUM,
    nullable: true,
    description:
      'Qué documento es ese número. CC si nadie lo dijo; null si no hay número.',
  });
