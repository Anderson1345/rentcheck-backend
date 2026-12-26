import { ApiProperty } from '@nestjs/swagger';
import { TipoUnidad } from '@prisma/client';
import { AnuncioPublicoDto } from '../../anuncio/dto/anuncio-publico.dto';

export class PaginaDeAnunciosDto {
  /** Hasta 20, cada uno con una sola foto. */
  @ApiProperty({ type: () => [AnuncioPublicoDto] })
  items!: AnuncioPublicoDto[];

  /** Cuántos hay en total con estos filtros. */
  @ApiProperty({ example: 34 })
  cantidad!: number;

  /** null si no hay más. */
  @ApiProperty({ type: String, nullable: true })
  siguiente_cursor!: string | null;

  @ApiProperty({
    type: () => AnuncioPublicoDto,
    nullable: true,
    description:
      'Solo si no salió nada y se puso un máximo: el más barato que cumple todo lo demás. Con su `al_mes.total_centavos` se puede ofrecer subir el máximo. null si tampoco hay.',
  })
  mas_barato!: AnuncioPublicoDto | null;
}

export class CiudadConAnunciosDto {
  @ApiProperty({ example: 'Bogotá' })
  nombre!: string;

  @ApiProperty({ example: 12 })
  anuncios!: number;
}

export class ZonaConAnunciosDto extends CiudadConAnunciosDto {
  @ApiProperty({ example: 'Suba' })
  declare nombre: string;

  @ApiProperty({ example: 'Bogotá' })
  ciudad!: string;
}

export class ZonasDto {
  /** Todas las que tienen anuncios, aunque se haya pedido una. */
  @ApiProperty({ type: () => [CiudadConAnunciosDto] })
  ciudades!: CiudadConAnunciosDto[];

  @ApiProperty({
    type: () => [ZonaConAnunciosDto],
    description:
      'En Bogotá van siempre las 20, aunque alguna no tenga anuncios. En las demás ciudades, solo las que tienen.',
  })
  localidades!: ZonaConAnunciosDto[];

  @ApiProperty({ type: () => [ZonaConAnunciosDto] })
  barrios!: ZonaConAnunciosDto[];
}

export class ContigoDto {
  @ApiProperty()
  guardado!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'La conversación que ya tienes por este anuncio, si la hay.',
  })
  conversacion_id!: string | null;
}

export class AnuncioDetalleDto extends AnuncioPublicoDto {
  @ApiProperty({
    type: () => ContigoDto,
    nullable: true,
    description: 'null sin sesión, o con la de quien arrienda.',
  })
  contigo!: ContigoDto | null;
}

export class ComparacionDto {
  @ApiProperty({ type: () => AnuncioPublicoDto })
  a!: AnuncioPublicoDto;

  @ApiProperty({ type: () => AnuncioPublicoDto })
  b!: AnuncioPublicoDto;

  @ApiProperty({
    example: 15_000_000,
    description:
      'Cuánto cambia el total al mes entre los dos, siempre positivo. Cuál cuesta más se ve en `al_mes`.',
  })
  diferencia_centavos!: number;
}

export const ESTADOS_GUARDADO = [
  'VISIBLE',
  'YA_SE_ARRENDO',
  'NO_DISPONIBLE',
] as const;
export type EstadoGuardado = (typeof ESTADOS_GUARDADO)[number];

export class AnuncioGuardadoDto {
  @ApiProperty({ example: 'K7M2QX9A' })
  codigo!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  guardado_en!: Date;

  @ApiProperty({ enum: ESTADOS_GUARDADO, enumName: 'EstadoGuardado' })
  estado!: EstadoGuardado;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Ya se arrendó',
    description:
      '«Ya se arrendó» o «Ahora no está disponible»; null si se puede ver.',
  })
  aviso!: string | null;

  @ApiProperty({ example: 'Apartamento de 2 habitaciones' })
  titulo!: string;

  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad' })
  tipo!: TipoUnidad;

  @ApiProperty({ example: 'Bogotá' })
  ciudad!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Suba' })
  localidad!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Niza' })
  barrio!: string | null;

  @ApiProperty({
    type: () => AnuncioPublicoDto,
    nullable: true,
    description: 'Con una sola foto. null si ahora no se puede ver.',
  })
  anuncio!: AnuncioPublicoDto | null;
}

export class SiEstaGuardadoDto {
  @ApiProperty({ example: 'K7M2QX9A' })
  codigo!: string;

  @ApiProperty()
  guardado!: boolean;
}
