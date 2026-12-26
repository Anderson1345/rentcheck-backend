import { ApiPropertyOptional } from '@nestjs/swagger';
import { TipoUnidad } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { FiltrosPortal } from '../../anuncio/tipos';
import { ORDENES_BUSQUEDA, type OrdenBusqueda } from '../orden';

type Entrada = { value: unknown };
/** Vacío es como si no viniera. El carácter nulo no lo recibe la base. */
const limpio = (valor: unknown): unknown =>
  typeof valor === 'string'
    ? valor.replaceAll('\0', '').trim() || undefined
    : valor;
const Texto = () => Transform(({ value }: Entrada) => limpio(value));
/** En la dirección todo llega como texto; en un cuerpo JSON, ya con su tipo. */
const Numero = () =>
  Transform(({ value }: Entrada) => {
    const valor = limpio(value);
    return typeof valor === 'string' ? Number(valor) : valor;
  });
const SiONo = () =>
  Transform(({ value }: Entrada) => {
    const valor = limpio(value);
    return valor === 'true' ? true : valor === 'false' ? false : valor;
  });
/** `null` se queda como llegó: al cambiar una búsqueda guardada, quita las zonas. */
const Lista = () =>
  Transform(({ value }: Entrada) =>
    value === undefined || value === null
      ? value
      : (Array.isArray(value) ? value : [value])
          .map(limpio)
          .filter((zona) => zona !== undefined),
  );
const opcionSiONo = (description: string) =>
  ApiPropertyOptional({ type: Boolean, nullable: true, description });

/** Los filtros de `FiltrosPortal`, para la búsqueda y para «Avísame». Sin el campo, o vacío, da igual. */
export class FiltrosPortalDto implements FiltrosPortal {
  @ApiPropertyOptional({
    enum: TipoUnidad,
    enumName: 'TipoUnidad',
    nullable: true,
  })
  @Texto()
  @IsOptional()
  @IsEnum(TipoUnidad)
  tipo?: TipoUnidad | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'Bogotá',
    description: 'Sin importar tildes ni mayúsculas.',
  })
  @Texto()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  ciudad?: string | null;

  @ApiPropertyOptional({
    type: [String],
    maxItems: 20,
    example: ['Suba', 'Niza'],
    description:
      'Barrios o localidades, con el nombre completo (los de `GET /portal/zonas`); basta con que case uno. En la dirección se repite: `zonas=Suba&zonas=Niza`.',
  })
  @Lista()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  zonas?: string[];

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 200_000_000,
    description: 'Lo máximo al mes con todo (`al_mes.total_centavos`).',
  })
  @Numero()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000_000_000)
  maximo_centavos?: number | null;

  @opcionSiONo(
    '`true`: aceptan mascotas. `false`: no aceptan. Si da igual, no lo mandes.',
  )
  @SiONo()
  @IsOptional()
  @IsBoolean()
  mascotas?: boolean | null;

  @opcionSiONo('`true`: con muebles. `false`: sin muebles.')
  @SiONo()
  @IsOptional()
  @IsBoolean()
  amoblado?: boolean | null;

  @opcionSiONo('`true`: tiene, incluido o aparte. `false`: no tiene.')
  @SiONo()
  @IsOptional()
  @IsBoolean()
  parqueadero?: boolean | null;

  @opcionSiONo('`true`: no piden codeudor. `false`: sí piden.')
  @SiONo()
  @IsOptional()
  @IsBoolean()
  sin_codeudor?: boolean | null;

  @opcionSiONo(
    '`true`: tiene. `false`: no tiene. Si nadie lo ha dicho, no sale en ninguno de los dos.',
  )
  @SiONo()
  @IsOptional()
  @IsBoolean()
  ascensor?: boolean | null;

  @opcionSiONo(
    '`true`: el lugar tiene arriendos terminados o arreglos resueltos en RentCheck. `false`: no tiene.',
  )
  @SiONo()
  @IsOptional()
  @IsBoolean()
  con_historia?: boolean | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 2,
    minimum: 1,
    maximum: 20,
  })
  @Numero()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  habitaciones_minimas?: number | null;
}

export class BuscarAnunciosDto extends FiltrosPortalDto {
  @ApiPropertyOptional({
    enum: ORDENES_BUSQUEDA,
    enumName: 'OrdenBusqueda',
    default: 'NUEVOS',
    description:
      '`NUEVOS`: los últimos publicados primero. `PRECIO`: de menor a mayor, al mes con todo. `TAMANO`: de mayor a menor.',
  })
  @Texto()
  @IsOptional()
  @IsIn(ORDENES_BUSQUEDA)
  orden?: OrdenBusqueda;

  @ApiPropertyOptional({
    description:
      'El `siguiente_cursor` de la página anterior, con los mismos filtros y el mismo orden.',
  })
  @Texto()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  cursor?: string;
}

export class ZonasQueryDto {
  @ApiPropertyOptional({
    example: 'Bogotá',
    description:
      'Solo las localidades y los barrios de esta ciudad. Sin ella, los de todas.',
  })
  @Texto()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  ciudad?: string;
}
