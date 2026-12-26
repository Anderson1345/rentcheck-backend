import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MotivoReporteAnuncio } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const MAXIMO_TEXTO_REPORTE = 500;
export const MAXIMO_EXPLICACION = 600;

/** La base no recibe el carácter nulo. */
const recortado = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replaceAll('\0', '').trim() : value;

export class ReportarAnuncioDto {
  @ApiProperty({
    enum: MotivoReporteAnuncio,
    enumName: 'MotivoReporteAnuncio',
    example: 'PIDE_PLATA_ANTES',
  })
  @IsEnum(MotivoReporteAnuncio)
  motivo!: MotivoReporteAnuncio;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAXIMO_TEXTO_REPORTE,
    description: 'Qué pasó. Solo lo lee quien revisa.',
    example: 'Me pidió un adelanto para apartarlo sin dejarme verlo.',
  })
  @Transform(
    ({ value }: { value: unknown }) => recortado({ value }) || undefined,
  )
  @IsOptional()
  @IsString()
  @MaxLength(MAXIMO_TEXTO_REPORTE)
  texto?: string;
}

export class ReporteHechoDto {
  @ApiProperty({ enum: MotivoReporteAnuncio, enumName: 'MotivoReporteAnuncio' })
  motivo!: MotivoReporteAnuncio;

  @ApiProperty({ type: String, nullable: true })
  texto!: string | null;

  @ApiProperty()
  creado_en!: Date;
}

export class ExplicarAnuncioDto {
  @ApiProperty({
    maxLength: MAXIMO_EXPLICACION,
    description: 'Tu versión. Solo la lee quien revisa y no se puede cambiar.',
    example: 'El lugar es mío y nunca pido plata antes del contrato.',
  })
  @Transform(recortado)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_EXPLICACION)
  texto!: string;
}
