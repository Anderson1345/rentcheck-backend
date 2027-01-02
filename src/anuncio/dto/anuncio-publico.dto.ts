import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AdministracionUnidad,
  Parqueadero,
  RespaldoPedido,
  TipoUnidad,
} from '@prisma/client';
import { type EspacioDeFoto, ESPACIOS_DE_FOTO } from '../espacio-de-foto';
import {
  CONCEPTOS_DEL_MES,
  type ConceptoDelMes,
  type DatosPublicosDelLugar,
  ORIGENES_DATO,
  type OrigenDato,
} from '../tipos';

// El cuerpo que ve quien busca (R16). Lo usan la búsqueda, la página pública y la vista previa: los tres, el mismo.
// Los decoradores van explícitos para que el esquema salga igual con o sin el plugin de Swagger.

export class RenglonDelMesDto {
  @ApiProperty({ enum: CONCEPTOS_DEL_MES, enumName: 'ConceptoDelMes' })
  concepto!: ConceptoDelMes;

  /** Cero si ya va en el arriendo o si no hay. Lo que nadie ha respondido no lleva renglón. */
  @ApiProperty({ example: 180_000_00 })
  valor_centavos!: number;

  /** Ya va en el valor del arriendo: no suma aparte. */
  @ApiProperty()
  incluido!: boolean;

  @ApiProperty({ enum: ORIGENES_DATO, enumName: 'OrigenDato' })
  origen!: OrigenDato;
}

export class TotalDelMesDto {
  /** Arriendo, administración si va aparte y servicios si no van incluidos. */
  @ApiProperty({ example: 1_650_000_00 })
  total_centavos!: number;

  @ApiProperty({ type: () => [RenglonDelMesDto] })
  renglones!: RenglonDelMesDto[];
}

export class FotoPublicaDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Dirección que vence; null si el archivo no está disponible.',
  })
  url!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'La pequeña. Si no hay, es la misma de `url`.',
  })
  miniatura_url!: string | null;

  @ApiProperty({
    enum: ESPACIOS_DE_FOTO,
    enumName: 'EspacioDeFoto',
    nullable: true,
    description:
      'Qué muestra, si es uno de la lista. null si lo que se escribió no se reconoce: el texto nunca sale.',
  })
  espacio!: EspacioDeFoto | null;
}

export class AnuncioPublicoDto implements DatosPublicosDelLugar {
  @ApiProperty({
    example: 'K7M2QX9A',
    description:
      'Vacío solo en la vista previa de algo que no se ha publicado.',
  })
  codigo!: string;

  /** El que escribió quien publicó o uno armado con los datos. */
  @ApiProperty({ example: 'Apartamento de 2 habitaciones' })
  titulo!: string;

  @ApiProperty({ type: String, nullable: true })
  descripcion!: string | null;

  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad' })
  tipo!: TipoUnidad;

  @ApiProperty({ example: 'Bogotá' })
  ciudad!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Suba' })
  localidad!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Niza' })
  barrio!: string | null;

  @ApiProperty({ type: () => [FotoPublicaDto] })
  fotos!: FotoPublicaDto[];

  @ApiProperty({ type: Number, nullable: true })
  metros_cuadrados!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  numero_habitaciones!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  numero_banos!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  piso!: number | null;

  @ApiProperty({ type: Boolean, nullable: true })
  ascensor!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true })
  acepta_mascotas!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true })
  amoblado!: boolean | null;

  @ApiProperty({ enum: Parqueadero, enumName: 'Parqueadero', nullable: true })
  parqueadero!: Parqueadero | null;

  @ApiProperty({
    enum: AdministracionUnidad,
    enumName: 'AdministracionUnidad',
    nullable: true,
  })
  administracion!: AdministracionUnidad | null;

  @ApiProperty({ type: Boolean, nullable: true })
  servicios_incluidos!: boolean | null;

  @ApiProperty({
    enum: RespaldoPedido,
    enumName: 'RespaldoPedido',
    nullable: true,
  })
  respaldo_pedido!: RespaldoPedido | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-03-01',
    description: 'Desde qué día se puede vivir ahí; null si ya está libre.',
  })
  libre_desde!: string | null;

  @ApiProperty({ type: () => TotalDelMesDto })
  al_mes!: TotalDelMesDto;

  @ApiPropertyOptional({
    description:
      'Solo en vivienda, y siempre true: la ley no deja pedir depósito (Ley 820 de 2003, art. 16).',
  })
  sin_deposito?: true;

  @ApiProperty({
    example: 'Rosalba',
    description: 'El primer nombre de quien arrienda. Nada más de esa persona.',
  })
  arrienda!: string;

  @ApiProperty({
    description:
      'El lugar tiene algo que contar: un arriendo terminado o un arreglo resuelto. Es la misma regla del filtro `con_historia`; se abre en `GET /portal/anuncios/:codigo/historia`.',
  })
  con_historia!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Cuándo se publicó. Confirmarlo, pausarlo o cambiarle el precio no la mueve. null solo en la vista previa de algo que no se ha publicado.',
  })
  publicado_en!: Date | null;
}
