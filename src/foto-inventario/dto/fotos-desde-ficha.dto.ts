import { ApiProperty } from '@nestjs/swagger';
import { Momento, RolSolicitante } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsUUID,
} from 'class-validator';
import { MAX_FOTOS_FICHA } from '../../inmueble/ficha/ficha.util';

export class FotosDesdeFichaDto {
  /** Ids de fotos de la ficha de la unidad de ese contrato. */
  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: MAX_FOTOS_FICHA,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FOTOS_FICHA)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

export class FotoInventarioDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  contrato_id!: string;

  @ApiProperty()
  unidad_id!: string;

  @ApiProperty({ enum: Momento })
  momento!: Momento;

  @ApiProperty()
  zona!: string;

  @ApiProperty()
  creado_en!: Date;

  /** La foto de la ficha de la que se copió; null si se subió directo. */
  @ApiProperty({ type: String, nullable: true })
  foto_unidad_id!: string | null;

  /** Cuándo se había tomado la foto de la ficha; null si se subió directo. */
  @ApiProperty({ type: Date, nullable: true })
  tomada_en!: Date | null;

  /** Quién la subió. Las de quien vive ahí se agregan al responder una entrega. */
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  subida_por!: RolSolicitante;

  /** Solo en las de quien vive ahí: el acta en que la agregó. */
  @ApiProperty({ type: String, nullable: true })
  acta_id!: string | null;

  /** URL firmada; null si el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;
}
