import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FrecuenciaBusqueda, TipoUnidad } from '@prisma/client';
import { IsBoolean, IsEnum, ValidateIf } from 'class-validator';
import type { FiltrosPortal } from '../../anuncio/tipos';
import { FiltrosPortalDto } from '../dto/filtros-portal.dto';

const FRECUENCIA = {
  enum: FrecuenciaBusqueda,
  enumName: 'FrecuenciaBusqueda',
  description:
    '`APENAS_SALGA`: un aviso cuando se publica, se activa o baja de precio uno así. `UNA_VEZ_AL_DIA`: todo lo de ayer en un solo aviso.',
} as const;
/** Sin el campo no cambia; `null` no es una respuesta. */
const SiViene = () =>
  ValidateIf((_objeto, valor: unknown) => valor !== undefined);

export class GuardarBusquedaDto extends FiltrosPortalDto {
  @ApiProperty(FRECUENCIA)
  @IsEnum(FrecuenciaBusqueda)
  frecuencia!: FrecuenciaBusqueda;
}

export class CambiarBusquedaDto extends FiltrosPortalDto {
  @ApiPropertyOptional(FRECUENCIA)
  @SiViene()
  @IsEnum(FrecuenciaBusqueda)
  frecuencia?: FrecuenciaBusqueda;

  @ApiPropertyOptional({
    type: Boolean,
    description: '`false` la apaga: sigue guardada, pero no avisa.',
  })
  @SiViene()
  @IsBoolean()
  activa?: boolean;
}

/** Los filtros de una búsqueda guardada: `null` (o sin zonas) es que da igual. */
export class FiltrosGuardadosDto implements Required<FiltrosPortal> {
  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad', nullable: true })
  tipo!: TipoUnidad | null;

  @ApiProperty({ type: String, nullable: true, example: 'Bogotá' })
  ciudad!: string | null;

  @ApiProperty({ type: [String], example: ['Suba', 'Niza'] })
  zonas!: string[];

  /** Lo máximo al mes con todo. */
  @ApiProperty({ type: Number, nullable: true, example: 200_000_000 })
  maximo_centavos!: number | null;

  @ApiProperty({ type: Boolean, nullable: true })
  mascotas!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true })
  amoblado!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true })
  parqueadero!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true })
  sin_codeudor!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true })
  ascensor!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true })
  con_historia!: boolean | null;

  @ApiProperty({ type: Number, nullable: true, example: 2 })
  habitaciones_minimas!: number | null;
}

export class AnuncioAvisadoDto {
  @ApiProperty({
    format: 'uuid',
    description: 'El mismo `recurso.id` de la alerta `BUSQUEDA_CON_ANUNCIOS`.',
  })
  anuncio_id!: string;

  @ApiProperty({
    example: 'K7M2QX9A',
    description: 'Para abrirlo con `GET /portal/anuncios/:codigo`.',
  })
  codigo!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  avisado_en!: Date;
}

export class BusquedaGuardadaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    type: () => FiltrosGuardadosDto,
    description:
      'Sirven tal cual en `GET /portal/anuncios`, sin los que están en null.',
  })
  filtros!: FiltrosGuardadosDto;

  @ApiProperty({ enum: FrecuenciaBusqueda, enumName: 'FrecuenciaBusqueda' })
  frecuencia!: FrecuenciaBusqueda;

  @ApiProperty()
  activa!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'Solo avisa lo que salga después. Se mueve al cambiar los filtros o al volver a encenderla.',
  })
  desde!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({
    type: () => [AnuncioAvisadoDto],
    description:
      'Los últimos 20 que ya le avisamos por esta búsqueda, el más reciente primero. Alguno puede ya no estar disponible.',
  })
  avisados!: AnuncioAvisadoDto[];
}

export class DemandaDto {
  @ApiProperty({
    description:
      '`true` si son menos de 3 personas, o ninguna: no se dice cuál de las dos.',
  })
  sin_datos!: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 7,
    minimum: 3,
    description: 'null cuando `sin_datos` es `true`.',
  })
  personas!: number | null;

  @ApiProperty({ example: '7 personas buscan algo así.' })
  texto!: string;
}
