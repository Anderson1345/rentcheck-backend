import { ApiProperty } from '@nestjs/swagger';
import { TopeCanonUnidadDto } from '../../tope-canon/dto/tope-canon-unidad.dto';
import { MAXIMO_FRASES_NO_ENTENDIDAS } from '../esquema-caracteristicas';
import {
  AdvertenciaEstimacion,
  AMOBLADOS,
  type Caracteristicas,
  CARACTERISTICAS_AJUSTE,
  type CaracteristicaAjuste,
  type Confianza,
  CONFIANZAS,
  ESTADOS,
  ORIGENES_COMPARABLE,
  type OrigenComparable,
  PARQUEADEROS,
  RESPUESTAS,
  type ResultadoEstimacion,
  ZONAS_COMUNES,
} from '../tipos';

export class RangoSugeridoDto {
  @ApiProperty({ type: 'integer', example: 152_000_000 })
  minimo_centavos!: number;

  @ApiProperty({ type: 'integer', example: 178_000_000 })
  maximo_centavos!: number;
}

export class AnclaDto {
  @ApiProperty({ enum: ORIGENES_COMPARABLE })
  origen!: OrigenComparable;

  @ApiProperty({
    type: 'integer',
    example: 2,
    description: 'Cuántos comparables de ese origen se usaron.',
  })
  cantidad!: number;

  @ApiProperty({
    example: 0.5,
    description: 'Peso del origen en la cuenta (de 0 a 1).',
  })
  peso!: number;
}

export class AjusteDto {
  @ApiProperty({ enum: CARACTERISTICAS_AJUSTE })
  caracteristica!: CaracteristicaAjuste;

  @ApiProperty({ example: 5, description: 'Porcentaje; negativo si baja.' })
  porcentaje!: number;
}

export class CaracteristicasDto implements Caracteristicas {
  @ApiProperty({ enum: PARQUEADEROS })
  parqueadero!: Caracteristicas['parqueadero'];

  @ApiProperty({ enum: AMOBLADOS })
  amoblado!: Caracteristicas['amoblado'];

  @ApiProperty({ enum: ESTADOS })
  estado!: Caracteristicas['estado'];

  @ApiProperty({ enum: RESPUESTAS })
  ascensor!: Caracteristicas['ascensor'];

  @ApiProperty({ type: 'integer', nullable: true })
  piso!: number | null;

  @ApiProperty({ enum: ZONAS_COMUNES, isArray: true })
  zonas_comunes!: Caracteristicas['zonas_comunes'];

  @ApiProperty({ enum: RESPUESTAS })
  transporte_cercano!: Caracteristicas['transporte_cercano'];

  @ApiProperty({ enum: RESPUESTAS })
  incluye_administracion!: Caracteristicas['incluye_administracion'];

  @ApiProperty({ enum: RESPUESTAS })
  incluye_servicios!: Caracteristicas['incluye_servicios'];

  @ApiProperty({
    type: [String],
    maxItems: MAXIMO_FRASES_NO_ENTENDIDAS,
    description: 'Frases de la descripción que no se pudieron interpretar.',
  })
  no_entendido!: string[];
}

export class UsoDeIaDto {
  @ApiProperty({
    description:
      'True si la IA leyó la descripción. False si no hacía falta, está apagada, falló o no hay cupo: el cálculo se hace igual, sin ajustes por características.',
  })
  usada!: boolean;
}

export class BaseEstimacionDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Área de la unidad en m²; null si no está guardada.',
  })
  area_m2!: number | null;

  @ApiProperty({
    type: 'integer',
    description:
      'Otras unidades del arrendador que sirvieron de referencia (y la consultada, si está desocupada).',
  })
  comparables_propios!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Los que vinieron en la petición.',
  })
  comparables_declarados!: number;
}

/** Respuesta de `POST /unidades/:id/precio-sugerido`. */
export class PrecioSugeridoRespuestaDto implements ResultadoEstimacion {
  @ApiProperty({ example: '2026.12-1' })
  version_reglas!: string;

  @ApiProperty({
    type: () => RangoSugeridoDto,
    nullable: true,
    description:
      'Null si no hay comparables o si el tope legal es 0. Nunca supera el tope legal.',
  })
  rango!: RangoSugeridoDto | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    example: 165_000_000,
    description:
      'Canon mensual sugerido, en centavos. Null si no hay comparables o si el tope legal es 0. Nunca supera el tope legal.',
  })
  sugerido_centavos!: number | null;

  @ApiProperty({ type: () => TopeCanonUnidadDto })
  tope_legal!: TopeCanonUnidadDto;

  @ApiProperty({ enum: CONFIANZAS })
  confianza!: Confianza;

  @ApiProperty({ type: () => [AnclaDto] })
  anclas!: AnclaDto[];

  @ApiProperty({ type: () => [AjusteDto] })
  ajustes!: AjusteDto[];

  @ApiProperty({
    enum: AdvertenciaEstimacion,
    enumName: 'AdvertenciaEstimacion',
    isArray: true,
  })
  advertencias!: AdvertenciaEstimacion[];

  @ApiProperty({
    maxLength: 600,
    description:
      'De dónde sale la cifra, o qué falta para tenerla. La escribe el servidor, no la IA.',
  })
  explicacion!: string;

  @ApiProperty({ type: () => CaracteristicasDto })
  caracteristicas!: CaracteristicasDto;

  @ApiProperty({ type: () => UsoDeIaDto })
  ia!: UsoDeIaDto;

  @ApiProperty({ type: () => BaseEstimacionDto })
  base!: BaseEstimacionDto;
}
