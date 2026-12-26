import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AdministracionUnidad,
  Parqueadero,
  RespaldoPedido,
  TipoUnidad,
  UsoPermitido,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../../common/dinero.constants';
import type { DatosFicha, FaltaDeFicha } from '../ficha.util';
import { FALTAS_POSIBLES, MAX_FOTOS_FICHA } from '../ficha.util';

const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** En un formulario todo llega como texto: «false» es false. */
const booleanoDeFormulario = ({
  obj,
  key,
}: {
  obj: Record<string, unknown>;
  key: string;
}) => {
  const crudo = obj[key];
  return crudo === 'true' ? true : crudo === 'false' ? false : crudo;
};

/** Un campo que no viene no cambia; `null` lo deja otra vez sin responder. */
export class ActualizarFichaDto {
  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(1_000_000)
  metros_cuadrados?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  numero_habitaciones?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  numero_banos?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  ocupantes_maximos?: number | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  acepta_mascotas?: boolean | null;

  /** Un sótano va en negativo. */
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: -10,
    maximum: 200,
  })
  @IsOptional()
  @IsInt()
  @Min(-10)
  @Max(200)
  piso?: number | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  amoblado?: boolean | null;

  @ApiPropertyOptional({ enum: Parqueadero, nullable: true })
  @IsOptional()
  @IsEnum(Parqueadero)
  parqueadero?: Parqueadero | null;

  @ApiPropertyOptional({ enum: AdministracionUnidad, nullable: true })
  @IsOptional()
  @IsEnum(AdministracionUnidad)
  administracion?: AdministracionUnidad | null;

  /** Al mes. Con NO_HAY no se acepta, y pasar a NO_HAY lo borra. */
  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  administracion_centavos?: number | null;

  /** Si el arriendo incluye los servicios públicos. */
  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  servicios_incluidos?: boolean | null;

  /** Cuánto suelen costar al mes. */
  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  servicios_estimado_centavos?: number | null;

  @ApiPropertyOptional({ enum: RespaldoPedido, nullable: true })
  @IsOptional()
  @IsEnum(RespaldoPedido)
  respaldo_pedido?: RespaldoPedido | null;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, {
    message: 'disponible_desde va como AAAA-MM-DD',
  })
  disponible_desde?: string | null;

  /** Se puede decir, pero no se exige: nunca sale en `faltan`. */
  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  ascensor?: boolean | null;
}

export class SubirFotoFichaDto {
  /** Sala, cocina, baño… */
  @ApiProperty({ maxLength: 60 })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  espacio!: string;

  @IsOptional()
  @Transform(booleanoDeFormulario)
  @IsBoolean()
  visible?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  tomada_en?: Date;
}

export class ActualizarFotoFichaDto {
  @ApiPropertyOptional({ maxLength: 60 })
  @ValidateIf((_o, valor) => valor !== undefined)
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  espacio?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, valor) => valor !== undefined)
  @IsBoolean()
  visible?: boolean;

  /**
   * La foto se tomó con alguien viviendo ahí (`con_alguien_viviendo`) y quien arrienda, después de verla, dice si puede
   * salir en el anuncio. En una foto que no es de esas, true responde 409 `FOTO_SIN_NADIE_VIVIENDO`.
   */
  @ApiPropertyOptional()
  @ValidateIf((_o, valor) => valor !== undefined)
  @IsBoolean()
  mostrar_habitada?: boolean;
}

export class OrdenarFotosFichaDto {
  /** Todas las fotos de la ficha, en el orden que deben quedar. */
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FOTOS_FICHA)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

export class DatosFichaDto implements DatosFicha {
  @ApiProperty({ type: Number, nullable: true })
  metros_cuadrados!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  numero_habitaciones!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  numero_banos!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  ocupantes_maximos!: number | null;

  @ApiProperty({ type: Boolean, nullable: true })
  acepta_mascotas!: boolean | null;

  @ApiProperty({ type: Number, nullable: true })
  piso!: number | null;

  @ApiProperty({ type: Boolean, nullable: true })
  amoblado!: boolean | null;

  @ApiProperty({ enum: Parqueadero, nullable: true })
  parqueadero!: Parqueadero | null;

  @ApiProperty({ enum: AdministracionUnidad, nullable: true })
  administracion!: AdministracionUnidad | null;

  @ApiProperty({ type: Number, nullable: true })
  administracion_centavos!: number | null;

  @ApiProperty({ type: Boolean, nullable: true })
  servicios_incluidos!: boolean | null;

  @ApiProperty({ type: Number, nullable: true })
  servicios_estimado_centavos!: number | null;

  @ApiProperty({ enum: RespaldoPedido, nullable: true })
  respaldo_pedido!: RespaldoPedido | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  disponible_desde!: string | null;

  /** No sale en `faltan`. */
  @ApiProperty({ type: Boolean, nullable: true })
  ascensor!: boolean | null;
}

export class FotoFichaDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  espacio!: string;

  @ApiProperty()
  orden!: number;

  @ApiProperty()
  visible!: boolean;

  @ApiProperty()
  tomada_en!: Date;

  /** URL firmada; null si el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;

  /** La pequeña, si la app la mandó. URL firmada; null si no hay o no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  miniatura_url!: string | null;

  /** Se tomó durante un contrato: muestra las cosas de quien vivía ahí y no sale sola en el anuncio. */
  @ApiProperty()
  con_alguien_viviendo!: boolean;

  /** Quien arrienda la vio y dijo que sí puede salir. */
  @ApiProperty()
  mostrar_habitada!: boolean;
}

export class FichaUnidadDto {
  @ApiProperty()
  unidad_id!: string;

  @ApiProperty()
  nombre!: string;

  @ApiProperty({ enum: TipoUnidad })
  tipo!: TipoUnidad;

  @ApiProperty({ enum: UsoPermitido })
  uso_permitido!: UsoPermitido;

  @ApiProperty({ type: () => DatosFichaDto })
  datos!: DatosFichaDto;

  @ApiProperty({ type: () => [FotoFichaDto] })
  fotos!: FotoFichaDto[];

  /** Lo que está sin responder y aplica a este lugar. Un «No» es una respuesta. */
  @ApiProperty({ enum: FALTAS_POSIBLES, isArray: true })
  faltan!: FaltaDeFicha[];
}
