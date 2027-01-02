import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  EstadoContrato,
  TipoDocumentoIdentidad,
  TipoPlantillaContrato,
} from '@prisma/client';
import {
  Equals,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class ContratoUnidoDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'null mientras quien preguntó no lo haya aceptado. Desde ahí, ya es un arriendo suyo en `/inquilino/contratos/:id`.',
  })
  aceptado_en!: Date | null;
}

export class DocumentoPorAceptarDto {
  @ApiProperty({
    example: 1,
    description:
      'Se devuelve en `documento_version` al aceptar: dice cuál fue la que se vio.',
  })
  version!: number;

  @ApiProperty()
  generado_en!: Date;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'El PDF completo, con dirección que vence. null si el archivo no está disponible en este momento.',
  })
  url_firmada!: string | null;
}

export class ContratoPorAceptarDto extends ContratoUnidoDto {
  @ApiProperty({
    enum: TipoPlantillaContrato,
    enumName: 'TipoPlantillaContrato',
  })
  tipo_plantilla!: TipoPlantillaContrato;

  @ApiProperty({ example: 120_000_000 })
  canon_centavos!: number;

  @ApiProperty({ type: Number, nullable: true, example: null })
  deposito_centavos!: number | null;

  @ApiProperty({ example: 5 })
  dia_pago!: number;

  @ApiProperty({ example: '2027-03-01' })
  fecha_inicio!: string;

  @ApiProperty({ example: '2028-02-29' })
  fecha_fin!: string;

  @ApiProperty({
    type: () => DocumentoPorAceptarDto,
    nullable: true,
    description:
      'null mientras se prepara, también después de una corrección: todavía no se puede aceptar.',
  })
  documento!: DocumentoPorAceptarDto | null;
}

/** Lo que `POST /contratos` pide y todavía no se sabe. */
export const FALTAS_DEL_CONTRATO = [
  'nombre_completo',
  'cedula',
  'telefono',
  'canon_centavos',
  'dia_pago',
  'forma_pago',
  'datos_recaudo',
  'fecha_inicio',
  'fecha_fin',
] as const;
export type FaltaDelContrato = (typeof FALTAS_DEL_CONTRATO)[number];

export class PersonaDelContratoLlenoDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Hermenegildo',
    description:
      'Solo el primer nombre, que es el que se ve en la conversación. El completo lo escribe quien arrienda.',
  })
  nombre!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '3167778899',
    description: 'null si no lo ha compartido en la conversación.',
  })
  telefono!: string | null;
}

export class CuerpoDelContratoLlenoDto {
  @ApiProperty({ format: 'uuid' })
  conversacion_id!: string;

  @ApiProperty({ format: 'uuid' })
  unidad_id!: string;

  @ApiProperty({
    enum: TipoPlantillaContrato,
    enumName: 'TipoPlantillaContrato',
  })
  tipo_plantilla!: TipoPlantillaContrato;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 120_000_000,
    description: 'El arriendo de la ficha. null si está en cero.',
  })
  canon_centavos!: number | null;

  @ApiProperty({ type: () => PersonaDelContratoLlenoDto })
  inquilino_nuevo!: PersonaDelContratoLlenoDto;
}

export class ContratoLlenoDto {
  @ApiProperty({
    type: () => CuerpoDelContratoLlenoDto,
    description: 'Los campos de `POST /contratos` que ya se saben.',
  })
  contrato!: CuerpoDelContratoLlenoDto;

  @ApiProperty({
    enum: FALTAS_DEL_CONTRATO,
    isArray: true,
    description:
      'Lo que hay que preguntar o escribir antes de enviarlo. `nombre_completo` y `telefono` van en `inquilino_nuevo`, igual que `cedula`.',
  })
  faltan!: FaltaDelContrato[];
}

export class AceptarContratoDto {
  @ApiProperty({
    maxLength: 40,
    example: '1.032.456.789',
    description:
      'Tiene que ser la del contrato. Con puntos o sin ellos da lo mismo.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  cedula!: string;

  @IsOptional()
  @IsEnum(TipoDocumentoIdentidad)
  @ApiPropertyOptional({
    enum: TipoDocumentoIdentidad,
    enumName: 'TipoDocumentoIdentidad',
    description:
      'Qué documento es. Sin él, CC. También tiene que ser el del contrato: si no, la misma respuesta que con otro número.',
  })
  tipo_documento?: TipoDocumentoIdentidad;

  /** La persona dijo que lo leyó completo y está de acuerdo. */
  @ApiProperty({ enum: [true] })
  @Equals(true)
  entiendo!: true;

  @ApiPropertyOptional({
    example: 1,
    description:
      'La `documento.version` que se vio. Si el contrato se corrigió después, responde CONTRATO_CAMBIO.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  documento_version?: number;
}
