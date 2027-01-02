import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CategoriaGasto } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinDate,
} from 'class-validator';
import type { ComprobanteTipo } from '../../common/comprobante-tipo.util';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { NoEsFechaFutura } from '../../common/validadores-fecha';

export const MAXIMO_EN_QUE = 80;
export const MAXIMO_MOTIVO = 200;
export const LIMITE_GASTOS_POR_DEFECTO = 20;
export const LIMITE_GASTOS_MAXIMO = 50;
/** Un año anterior casi siempre está mal escrito. */
const PRIMER_ANIO = 2000;
const ULTIMO_ANIO = 2100;

/** Texto de un solo renglón, sin espacios sobrantes. */
const UnRenglon = (maximo: number) =>
  applyDecorators(
    ApiProperty({ type: String, minLength: 1, maxLength: maximo }),
    Transform(({ value }): unknown =>
      typeof value === 'string'
        ? value.replace(/[\p{Cc}\s]+/gu, ' ').trim()
        : value,
    ),
    IsString(),
    IsNotEmpty(),
    MaxLength(maximo),
  );

/** En multipart, un booleano llega como texto. */
const SiONo = (description: string) =>
  applyDecorators(
    ApiPropertyOptional({ type: Boolean, default: false, description }),
    IsOptional(),
    Transform(({ value }): unknown =>
      value === 'true' ? true : value === 'false' ? false : value,
    ),
    IsBoolean(),
  );

const Anio = () =>
  applyDecorators(
    ApiPropertyOptional({
      type: Number,
      minimum: PRIMER_ANIO,
      maximum: ULTIMO_ANIO,
      example: 2026,
      description: 'Sin él, el año en curso en Bogotá.',
    }),
    IsOptional(),
    Type(() => Number),
    IsInt(),
    Min(PRIMER_ANIO),
    Max(ULTIMO_ANIO),
  );

class DatosDeGastoDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  inmueble_id!: string;

  @ApiProperty({ enum: CategoriaGasto, enumName: 'CategoriaGasto' })
  @IsEnum(CategoriaGasto)
  categoria!: CategoriaGasto;

  /** En qué se gastó. */
  @UnRenglon(MAXIMO_EN_QUE)
  en_que!: string;

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: MAX_CENTAVOS_INT,
    description: 'En centavos.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  valor_centavos!: number;

  /** El día en que se pagó. No puede ser futuro. */
  @ApiProperty({ type: String, format: 'date' })
  @Type(() => Date)
  @IsDate()
  @MinDate(new Date(Date.UTC(PRIMER_ANIO, 0, 1)), {
    message: 'Revisa el año de la fecha.',
  })
  @NoEsFechaFutura()
  dia!: Date;

  @SiONo(
    '`true`: es otro gasto aunque se parezca a un arreglo que ya se suma solo.',
  )
  confirmar_repetido?: boolean;
}

export class AnotarGastoDto extends DatosDeGastoDto {
  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description:
      'Sin ella, es de todo el inmueble. Tiene que ser de ese inmueble.',
  })
  @IsOptional()
  @Transform(({ value }): unknown => value || undefined)
  @IsUUID()
  unidad_id?: string;
}

/** Lo que no llega queda como estaba. */
export class CorregirGastoDto extends PartialType(DatosDeGastoDto) {
  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'null (o vacía) lo deja de todo el inmueble. Si cambia el inmueble y esta no llega, también.',
  })
  @IsOptional()
  @Transform(({ value }): unknown => (value === '' ? null : value))
  @IsUUID()
  unidad_id?: string | null;

  @SiONo('`true` quita la foto o el PDF. No va junto con `archivo`.')
  quitar_archivo?: boolean;
}

export class AnularGastoDto {
  /** Por qué se anula. */
  @UnRenglon(MAXIMO_MOTIVO)
  motivo!: string;
}

export class AnioQueryDto {
  @Anio()
  anio?: number;
}

export class GastosQueryDto extends AnioQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Solo los de ese inmueble.',
  })
  @IsOptional()
  @IsUUID()
  inmueble_id?: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: 1,
    maximum: LIMITE_GASTOS_MAXIMO,
    default: LIMITE_GASTOS_POR_DEFECTO,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIMITE_GASTOS_MAXIMO)
  limite?: number;

  @ApiPropertyOptional({
    description:
      'Cursor opaco: el `siguiente_cursor` de la página anterior. Uno inválido responde 400.',
  })
  @IsOptional()
  @IsString()
  cursor?: string;
}

export class InmuebleDeGastoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  direccion!: string;
}

export class UnidadDeGastoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  nombre!: string;
}

export class GastoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: () => InmuebleDeGastoDto })
  inmueble!: InmuebleDeGastoDto;

  /** null: es de todo el inmueble. */
  @ApiProperty({ type: () => UnidadDeGastoDto, nullable: true })
  unidad!: UnidadDeGastoDto | null;

  @ApiProperty({ enum: CategoriaGasto, enumName: 'CategoriaGasto' })
  categoria!: CategoriaGasto;

  @ApiProperty()
  en_que!: string;

  @ApiProperty({ description: 'En centavos.' })
  valor_centavos!: number;

  @ApiProperty({ type: String, format: 'date', example: '2026-12-03' })
  dia!: string;

  /** null: no tiene foto ni PDF. */
  @ApiProperty({ enum: ['IMAGEN', 'PDF'], nullable: true })
  archivo_tipo!: ComprobanteTipo | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  /** Con fecha, está anulado: no suma y ya no se corrige. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  anulado_en!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  motivo_anulacion!: string | null;
}

export class GastoDetalleDto extends GastoDto {
  /** URL firmada por un rato. null si no tiene archivo o si no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  archivo_url!: string | null;
}

export class PaginaGastosDto {
  /** Del más nuevo al más viejo, también los anulados. */
  @ApiProperty({ type: () => GastoDto, isArray: true })
  items!: GastoDto[];

  /** null si no hay más. */
  @ApiProperty({ type: String, nullable: true })
  siguiente_cursor!: string | null;
}
