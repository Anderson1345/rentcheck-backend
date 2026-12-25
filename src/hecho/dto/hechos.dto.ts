import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ActorHecho, MedioHecho, TipoHecho } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export const LIMITE_HECHOS_POR_DEFECTO = 20;
export const LIMITE_HECHOS_MAXIMO = 50;

export class HechosQueryDto {
  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: LIMITE_HECHOS_MAXIMO,
    default: LIMITE_HECHOS_POR_DEFECTO,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIMITE_HECHOS_MAXIMO)
  limite?: number;

  @ApiPropertyOptional({
    description:
      'Cursor opaco: el `siguiente_cursor` de la página anterior. Uno inválido responde 400.',
  })
  @IsOptional()
  @IsString()
  cursor?: string;
}

export class HechoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: TipoHecho, enumName: 'TipoHecho' })
  tipo!: TipoHecho;

  /** Quién lo hizo. SISTEMA: lo hizo RentCheck solo (tareas diarias, emisión de un recibo). */
  @ApiProperty({ enum: ActorHecho, enumName: 'ActorHecho' })
  actor!: ActorHecho;

  @ApiProperty({ enum: MedioHecho, enumName: 'MedioHecho' })
  medio!: MedioHecho;

  @ApiProperty({ type: String, format: 'date-time' })
  ocurrido_en!: Date;

  @ApiProperty({ type: String, nullable: true })
  pago_id!: string | null;

  @ApiProperty({ type: String, nullable: true })
  solicitud_id!: string | null;

  @ApiProperty({ type: String, nullable: true })
  documento_emitido_id!: string | null;

  @ApiProperty({ type: String, nullable: true })
  incremento_id!: string | null;

  @ApiProperty({ type: String, nullable: true })
  prorroga_id!: string | null;

  /** Cómo estaba: estados, valores en centavos y días `AAAA-MM-DD`; los campos dependen de `tipo`. */
  @ApiProperty({ type: Object, additionalProperties: true, nullable: true })
  antes!: object | null;

  /** Cómo quedó; los campos dependen de `tipo`. */
  @ApiProperty({ type: Object, additionalProperties: true, nullable: true })
  despues!: object | null;
}

export class PaginaHechosDto {
  @ApiProperty({ type: () => HechoDto, isArray: true })
  items!: HechoDto[];

  /** null si no hay más. */
  @ApiProperty({ type: String, nullable: true })
  siguiente_cursor!: string | null;
}
