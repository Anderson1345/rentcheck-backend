import { ApiProperty } from '@nestjs/swagger';
import { CategoriaGasto } from '@prisma/client';

class TotalesDto {
  /** Lo mismo que dice Ingresos. */
  @ApiProperty({ description: 'En centavos.' })
  recibido_centavos!: number;

  /** De lo recibido, cuánto se pagó en línea de prueba: no entró plata de verdad. 0 si nada. Muéstralo siempre que no sea cero. */
  @ApiProperty({ description: 'En centavos.' })
  recibido_de_prueba_centavos!: number;

  @ApiProperty({ description: 'En centavos.' })
  gastado_centavos!: number;

  /** Recibido − gastado. Puede ser negativo. */
  @ApiProperty({ description: 'En centavos.' })
  quedo_centavos!: number;
}

export class GastadoPorCategoriaDto {
  @ApiProperty({ enum: CategoriaGasto, enumName: 'CategoriaGasto' })
  categoria!: CategoriaGasto;

  @ApiProperty()
  gastado_centavos!: number;
}

export class TotalesDeInmuebleDto extends TotalesDto {
  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty()
  direccion!: string;
}

export class TotalesDelMesDto extends TotalesDto {
  @ApiProperty({ example: '2026-12' })
  mes!: string;
}

export class ArregloEnGastosDto {
  @ApiProperty()
  solicitud_id!: string;

  @ApiProperty({ type: String, nullable: true })
  titulo!: string | null;

  @ApiProperty()
  inmueble_id!: string;

  /** Nombre de la unidad. */
  @ApiProperty()
  unidad!: string;

  /** Cuándo quedó resuelto. */
  @ApiProperty({ type: String, format: 'date' })
  dia!: string;

  @ApiProperty()
  costo_centavos!: number;

  /** Lo que se le descuenta del arriendo a quien vive ahí porque pagó esa parte. Ya baja lo recibido: se resta del costo. */
  @ApiProperty()
  descontado_centavos!: number;

  /** Lo que ha pagado quien vive ahí por un cobro, en cualquier año. Ya está en lo recibido: no se resta del costo. */
  @ApiProperty()
  pagado_por_inquilino_centavos!: number;

  /** Lo que suma en los gastos: costo − descontado, nunca menos de cero. */
  @ApiProperty()
  gastado_centavos!: number;
}

export class ArreglosDelAnioDto {
  /** Incluido en `gastado_centavos` del año y en la categoría ARREGLO. */
  @ApiProperty()
  gastado_centavos!: number;

  /** Resueltos en el año sin costo anotado: no suman. */
  @ApiProperty()
  sin_costo!: number;

  /** Con costo, pero resueltos antes de que RentCheck guardara el día: no suman en ningún año. */
  @ApiProperty()
  sin_fecha!: number;

  /** Los que se suman solos, del más viejo al más nuevo. */
  @ApiProperty({ type: () => ArregloEnGastosDto, isArray: true })
  con_costo!: ArregloEnGastosDto[];
}

/** Las tres particiones (categoría, inmueble y mes) suman exactamente el total. */
export class ResumenGastosDto extends TotalesDto {
  @ApiProperty({ example: 2026 })
  anio!: number;

  /** Hasta qué día: hoy, o el 31 de diciembre de un año pasado. */
  @ApiProperty({ type: String, format: 'date' })
  hasta!: string;

  /** Todas las categorías, también en cero. */
  @ApiProperty({ type: () => GastadoPorCategoriaDto, isArray: true })
  por_categoria!: GastadoPorCategoriaDto[];

  /** Todos sus inmuebles, también en cero. */
  @ApiProperty({ type: () => TotalesDeInmuebleDto, isArray: true })
  por_inmueble!: TotalesDeInmuebleDto[];

  /** De enero al mes actual, o a diciembre en un año pasado. */
  @ApiProperty({ type: () => TotalesDelMesDto, isArray: true })
  por_mes!: TotalesDelMesDto[];

  @ApiProperty({ type: () => ArreglosDelAnioDto })
  arreglos!: ArreglosDelAnioDto;
}
