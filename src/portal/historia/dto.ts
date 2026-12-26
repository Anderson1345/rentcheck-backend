import { ApiProperty } from '@nestjs/swagger';
import { ORIGENES_DATO, type OrigenDato } from '../../anuncio/tipos';
import { TEMAS_DE_ARREGLO, type TemaDeArreglo } from './tema-arreglo';

/** R17: todo esto sale de RentCheck; quien arrienda no lo escribe ni lo puede cambiar. */
const Origen = () =>
  ApiProperty({
    enum: ORIGENES_DATO,
    enumName: 'OrigenDato',
    example: 'REGISTRO',
  });

export class ArriendoTerminadoDto {
  @ApiProperty({ example: '2026-08', description: 'El mes en que terminó.' })
  mes!: string;

  @ApiProperty({
    example: 14,
    minimum: 1,
    description: 'Cuántos meses completos duró; menos de uno cuenta como 1.',
  })
  meses!: number;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      '`true`: terminó con un paz y salvo que sigue vigente. `null`: no hay, y eso NO dice que se debiera algo (casi siempre es que nadie lo pidió). Con `null` no digas nada.',
  })
  con_paz_y_salvo!: true | null;

  @Origen()
  origen!: OrigenDato;
}

export class ArregloResueltoDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-05',
    description: 'El mes en que quedó resuelto; null si no se guardó cuándo.',
  })
  mes!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 3,
    description:
      'En cuántos días se resolvió; 0 es el mismo día. null si no se sabe, o si lo anotó después quien arrienda: ahí las fechas son su palabra y no un registro.',
  })
  dias!: number | null;

  @ApiProperty({
    enum: TEMAS_DE_ARREGLO,
    enumName: 'TemaDeArreglo',
    description:
      'De qué fue. `OTRO` si no se reconoce. Lo que se escribió nunca sale.',
  })
  tema!: TemaDeArreglo;

  @Origen()
  origen!: OrigenDato;
}

export class QuienArriendaDto {
  @ApiProperty({ description: 'Comprobó su correo con un código.' })
  correo_comprobado!: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 4,
    description:
      'En cuántos días resuelve en promedio lo que le piden, en todos sus lugares. null con menos de 3 arreglos.',
  })
  dias_promedio_en_resolver!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 2,
    minimum: 1,
    description:
      'Cuántos arriendos, de todos sus lugares, terminaron con paz y salvo. null si no hay ninguno: no digas cero.',
  })
  arriendos_con_paz_y_salvo!: number | null;

  @Origen()
  origen!: OrigenDato;
}

export class HistoriaDelLugarDto {
  @ApiProperty({
    description:
      '`true`: el lugar todavía no tiene nada que contar y las dos listas van vacías. Es lo contrario del filtro `con_historia`.',
  })
  sin_datos!: boolean;

  @ApiProperty({
    type: () => [ArriendoTerminadoDto],
    description: 'Los de este lugar, el último primero. Hasta 50.',
  })
  arriendos!: ArriendoTerminadoDto[];

  @ApiProperty({
    type: () => [ArregloResueltoDto],
    description:
      'Los de este lugar que ya quedaron resueltos, el último primero. Hasta 50.',
  })
  arreglos!: ArregloResueltoDto[];

  @ApiProperty({ type: () => QuienArriendaDto })
  quien_arrienda!: QuienArriendaDto;
}
