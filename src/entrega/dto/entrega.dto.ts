import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EstadoActaEntrega, Momento, RolSolicitante } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const MAXIMO_LECTURA = 40;
export const MAXIMO_NOTA = 500;
const MAXIMO_NOTAS = 100;

const recortado = () =>
  Transform(({ value }): unknown =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Texto que se puede quitar con null o en blanco. */
function TextoQueSeQuita(maximo: number, description: string) {
  return (objeto: object, campo: string) => {
    ApiPropertyOptional({
      type: String,
      nullable: true,
      maxLength: maximo,
      description,
    })(objeto, campo);
    Transform(({ value }): unknown => {
      if (typeof value !== 'string') return value;
      return value.trim() === '' ? null : value.trim();
    })(objeto, campo);
    IsOptional()(objeto, campo);
    IsString()(objeto, campo);
    MaxLength(maximo)(objeto, campo);
  };
}

/** Lo que no llega queda como estaba y null lo quita. */
export class GuardarActaDto {
  /** Juegos de llaves que se entregan o, en la devolución, que se recibieron. */
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: 50,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  juegos_de_llaves?: number | null;

  @TextoQueSeQuita(MAXIMO_LECTURA, 'Lo que marca el contador de agua.')
  lectura_agua?: string | null;

  @TextoQueSeQuita(MAXIMO_LECTURA, 'Lo que marca el contador de luz.')
  lectura_luz?: string | null;

  @TextoQueSeQuita(MAXIMO_LECTURA, 'Lo que marca el contador de gas.')
  lectura_gas?: string | null;

  @TextoQueSeQuita(1000, 'La lee quien vive ahí.')
  observacion?: string | null;
}

export class AgregarFotoEntregaDto {
  @ApiProperty({ maxLength: 60, example: 'Cocina' })
  @recortado()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  zona!: string;
}

export class NotaNuevaDto {
  /** Una foto del acta; sin ella, la nota es general. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  foto_id?: string;

  @ApiProperty({ maxLength: MAXIMO_NOTA })
  @recortado()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_NOTA)
  texto!: string;

  /** Una foto que quien vive ahí agregó a esta misma acta. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  foto_propia_id?: string;
}

export class AceptarActaDto {
  /** Sin notas queda ACEPTADA; con alguna, ACEPTADA_CON_NOTAS. */
  @ApiPropertyOptional({ type: () => [NotaNuevaDto], maxItems: MAXIMO_NOTAS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_NOTAS)
  @ValidateNested({ each: true })
  @Type(() => NotaNuevaDto)
  notas?: NotaNuevaDto[];
}

export class ResumenActaDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: Momento, enumName: 'Momento' })
  momento!: Momento;

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ enum: EstadoActaEntrega, enumName: 'EstadoActaEntrega' })
  estado!: EstadoActaEntrega;

  /** La última que se envió de ese momento: la única que se puede aceptar. */
  @ApiProperty()
  es_la_ultima!: boolean;

  @ApiProperty({ type: Number, nullable: true })
  juegos_de_llaves!: number | null;

  @ApiProperty({ type: String, nullable: true })
  lectura_agua!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lectura_luz!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lectura_gas!: string | null;

  @ApiProperty({ type: String, nullable: true })
  observacion!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creada_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  enviada_en!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  respondida_en!: Date | null;
}

export class ActasEntregaDto {
  /** Primero la entrega y después la devolución; en cada una, de la primera versión a la última. */
  @ApiProperty({ type: () => [ResumenActaDto] })
  actas!: ResumenActaDto[];
}

export class NotaEntregaDto {
  @ApiProperty()
  texto!: string;

  @ApiProperty({ type: String, nullable: true })
  foto_propia_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creada_en!: Date;
}

export class FotoEntregaDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  zona!: string;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  subida_por!: RolSolicitante;

  /** Cuándo se tomó, si vino de la ficha de la unidad. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  tomada_en!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  /** URL firmada; null si el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;

  @ApiProperty({ type: () => [NotaEntregaDto] })
  notas!: NotaEntregaDto[];
}

export class FotoDeActaDto extends FotoEntregaDto {
  /** Para mostrar: lo que se anotó o «Sin comentarios», que no es lo mismo que estar bien. null sin respuesta. */
  @ApiProperty({ type: String, nullable: true, example: 'Sin comentarios' })
  comentario!: string | null;
}

export class ActaEntregaDto extends ResumenActaDto {
  /** Las que mandó quien arrienda. En una EN_ARMADO, las que se enviarían ahora. */
  @ApiProperty({ type: () => [FotoDeActaDto] })
  fotos!: FotoDeActaDto[];

  /** Las que agregó quien vive ahí al responder. */
  @ApiProperty({ type: () => [FotoEntregaDto] })
  fotos_del_inquilino!: FotoEntregaDto[];

  @ApiProperty({ type: () => [NotaEntregaDto] })
  notas_generales!: NotaEntregaDto[];

  /** Huella SHA-256 de lo que se envió; null en una EN_ARMADO. */
  @ApiProperty({ type: String, nullable: true })
  huella!: string | null;
}

export class ZonaComparadaDto {
  @ApiProperty({ example: 'Cocina' })
  zona!: string;

  @ApiProperty({ type: () => [FotoEntregaDto] })
  entrega!: FotoEntregaDto[];

  @ApiProperty({ type: () => [FotoEntregaDto] })
  devolucion!: FotoEntregaDto[];
}

/** Las dos cosas lado a lado. No dice qué cambió ni a quién le toca. */
export class CompararEntregaDto {
  /** La última que se envió, o null. */
  @ApiProperty({ type: () => ResumenActaDto, nullable: true })
  entrega!: ResumenActaDto | null;

  @ApiProperty({ type: () => ResumenActaDto, nullable: true })
  devolucion!: ResumenActaDto | null;

  @ApiProperty({ type: () => [ZonaComparadaDto] })
  zonas!: ZonaComparadaDto[];
}
