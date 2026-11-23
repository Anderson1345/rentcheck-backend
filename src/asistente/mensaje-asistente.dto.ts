import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import type { RolAsistente } from './herramientas/herramientas.tipos';

export const MAXIMO_TURNOS_HISTORIAL = 10;

export class TurnoHistorialDto {
  @ApiProperty({ enum: ['USUARIO', 'ASISTENTE'] })
  @IsIn(['USUARIO', 'ASISTENTE'])
  autor!: 'USUARIO' | 'ASISTENTE';

  @ApiProperty({ minLength: 1, maxLength: 1500 })
  @IsString()
  @Length(1, 1500)
  texto!: string;
}

export class MensajeAsistenteDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 1000,
    example: '¿Quién me debe?',
    description: 'Lo que escribe la persona (se recortan los espacios).',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 1000)
  mensaje!: string;

  @ApiPropertyOptional({
    type: () => [TurnoHistorialDto],
    maxItems: MAXIMO_TURNOS_HISTORIAL,
    description:
      'Turnos anteriores de la conversación (hasta 10). El servidor no guarda nada: la app los reenvía.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_TURNOS_HISTORIAL)
  @ValidateNested({ each: true })
  @Type(() => TurnoHistorialDto)
  historial?: TurnoHistorialDto[];

  @ApiPropertyOptional({
    enum: ['ARRENDADOR', 'INQUILINO'],
    description:
      'Solo para una sesión que tenga ambos roles. Debe ser un rol que el token tenga.',
  })
  @IsOptional()
  @IsIn(['ARRENDADOR', 'INQUILINO'])
  rol?: RolAsistente;
}

export class DestinoAccionDto {
  @ApiProperty({
    enum: [
      'CONTRATO',
      'PAGO',
      'ESTADO_CUENTA',
      'RECIBO',
      'PAZ_Y_SALVO',
      'DOCUMENTO_CONTRATO',
    ],
  })
  objeto!: string;

  @ApiPropertyOptional()
  contratoId?: string;

  @ApiPropertyOptional()
  pagoId?: string;

  @ApiPropertyOptional()
  documentoId?: string;
}

export class AccionAsistenteDto {
  @ApiProperty({ enum: ['ABRIR_PANTALLA', 'ABRIR_DOCUMENTO'] })
  tipo!: string;

  @ApiProperty()
  etiqueta!: string;

  @ApiProperty({ type: () => DestinoAccionDto })
  destino!: DestinoAccionDto;
}

export class RespuestaAsistenteDto {
  @ApiProperty({ description: 'Texto para la persona (sin enlaces).' })
  respuesta!: string;

  @ApiProperty({
    type: () => [AccionAsistenteDto],
    maxItems: 5,
    description:
      'Botones que la persona puede tocar en la app (máximo 5, sin duplicados). Los arma el servidor.',
  })
  acciones!: AccionAsistenteDto[];

  @ApiProperty({ type: [String] })
  herramientas_usadas!: string[];
}
