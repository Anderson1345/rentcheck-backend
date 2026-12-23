import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { MAXIMO_DESCRIPCION } from '../precio-sugerido.service';

export const MAXIMO_COMPARABLES_DECLARADOS = 5;

export class ComparableDeclaradoDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: MAX_CENTAVOS_INT,
    example: 150_000_000,
    description: 'Canon mensual en centavos.',
  })
  @IsInt()
  @IsPositive()
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  canon_centavos!: number;

  @ApiPropertyOptional({
    type: Number,
    example: 52.5,
    description: 'Área en m² (mayor que 0).',
  })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  area_m2?: number;
}

export class SolicitarPrecioSugeridoDto {
  @ApiPropertyOptional({
    maxLength: MAXIMO_DESCRIPCION,
    example: 'Remodelado, piso 5 sin ascensor, parqueadero cubierto.',
    description:
      'Cómo es la unidad, en palabras de la persona (se recortan los espacios). La IA solo saca características; nunca un precio.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(MAXIMO_DESCRIPCION)
  descripcion?: string;

  @ApiPropertyOptional({
    type: () => [ComparableDeclaradoDto],
    maxItems: MAXIMO_COMPARABLES_DECLARADOS,
    description:
      'Arriendos parecidos que la persona conoce. Siempre cuentan como DECLARADO.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_COMPARABLES_DECLARADOS)
  // ValidateNested deja pasar un null dentro de la lista.
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ComparableDeclaradoDto)
  comparables?: ComparableDeclaradoDto[];
}
