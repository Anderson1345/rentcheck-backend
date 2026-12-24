import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Equals,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { normalizarCorreo } from '../../common/utils/normalizar-correo';
import { ContrasenaValida } from '../contrasena.util';

const recortado = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Cuenta libre de quien vive en arriendo (BK1 F5): sin cédula y sin código. */
export class RegistroInquilinoDto {
  @Transform(recortado)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @ApiProperty({ maxLength: 120 })
  nombre!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizarCorreo(value) : value,
  )
  @IsEmail()
  @ApiProperty({ format: 'email' })
  correo!: string;

  @ContrasenaValida()
  @ApiProperty({
    minLength: 8,
    description: 'Mínimo 8 caracteres, con al menos una letra y un número.',
  })
  contrasena!: string;

  @IsOptional()
  @Transform(recortado)
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  @ApiPropertyOptional({ maxLength: 30 })
  telefono?: string;

  /** Tiene que ser true. */
  @Equals(true, {
    message: 'Para crear la cuenta hay que aceptar la política de datos.',
  })
  @ApiProperty({ enum: [true] })
  acepta_politica!: boolean;

  /** La versión que leyó (`GET /legal/politica/version`). */
  @IsString()
  @ApiProperty({ example: '2026-12-24' })
  politica_version!: string;
}
