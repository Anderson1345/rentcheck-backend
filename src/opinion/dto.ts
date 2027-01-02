import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RespuestaOpinion } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { PreguntaDelArriendo, PreguntaDelLugar } from './preguntas';
import { POR_QUE_NO, type PorQueNo } from './reglas-opinion';

export const MAXIMO_RESPUESTA = 300;

const Respuesta = (description: string) =>
  applyDecorators(
    ApiPropertyOptional({
      enum: RespuestaOpinion,
      enumName: 'RespuestaOpinion',
      nullable: true,
      description: `${description} null: sin responder.`,
    }),
    IsOptional(),
    IsEnum(RespuestaOpinion),
  );

type Respuestas<P extends string> = { [pregunta in P]?: unknown };

/** Quien vivió ahí, sobre el lugar. */
export class OpinionDelLugarDto implements Respuestas<PreguntaDelLugar> {
  @Respuesta('El agua.')
  agua?: RespuestaOpinion | null;

  @Respuesta('La humedad. BIEN es que no hay.')
  humedad?: RespuestaOpinion | null;

  @Respuesta('El ruido. BIEN es tranquilo.')
  ruido?: RespuestaOpinion | null;

  @Respuesta('La seguridad.')
  seguridad?: RespuestaOpinion | null;

  @Respuesta('Cómo atendieron los arreglos.')
  arreglos?: RespuestaOpinion | null;
}

/** Quien arrienda, sobre el arriendo. De los pagos no se pregunta. */
export class OpinionDelArriendoDto implements Respuestas<PreguntaDelArriendo> {
  @Respuesta('Cuidó el lugar.')
  cuido_el_lugar?: RespuestaOpinion | null;

  @Respuesta('Avisó los daños.')
  aviso_los_danos?: RespuestaOpinion | null;

  @Respuesta('La convivencia.')
  convivencia?: RespuestaOpinion | null;

  @Respuesta('Entregó el lugar como lo recibió.')
  devolucion?: RespuestaOpinion | null;

  @Respuesta('La comunicación.')
  comunicacion?: RespuestaOpinion | null;
}

export class ResponderOpinionDto {
  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: MAXIMO_RESPUESTA,
    description:
      'Sale en público, debajo de la opinión. Con la misma regla de los textos del anuncio: sin celular, correo, página web ni dirección.',
  })
  @Transform(({ value }): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_RESPUESTA)
  texto!: string;
}

export const ESTADOS_DE_TU_OPINION = [
  'ESPERANDO',
  'PUBLICADA',
  'RETIRADA',
] as const;

class TuOpinionDto {
  @ApiProperty({
    enum: ESTADOS_DE_TU_OPINION,
    enumName: 'EstadoDeTuOpinion',
    description:
      'ESPERANDO: nadie más la ve ni sabe que existe. RETIRADA: no sale en ninguna parte, y no se puede volver a opinar de este arriendo.',
  })
  estado!: (typeof ESTADOS_DE_TU_OPINION)[number];

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-03-15',
    description:
      'Solo ESPERANDO: el día en que sale aunque la otra parte no opine. Si opina antes, salen juntas.',
  })
  sale_el!: string | null;

  @ApiProperty({ description: 'Solo mientras está ESPERANDO.' })
  la_puedes_cambiar!: boolean;

  @ApiProperty({ description: 'Antes y después de salir.' })
  la_puedes_retirar!: boolean;
}

export class TuOpinionDelLugarDto extends TuOpinionDto {
  @ApiProperty({ type: () => OpinionDelLugarDto })
  respuestas!: OpinionDelLugarDto;
}
export class TuOpinionDelArriendoDto extends TuOpinionDto {
  @ApiProperty({ type: () => OpinionDelArriendoDto })
  respuestas!: OpinionDelArriendoDto;
}

class SiPuedesOpinarDto {
  @ApiProperty()
  puedes_opinar!: boolean;

  @ApiProperty({
    enum: POR_QUE_NO,
    enumName: 'PorQueNoOpinas',
    nullable: true,
    description:
      'SIGUE_EN_CURSO: el arriendo no ha terminado. SIN_CUENTA: quien vivió ahí no tiene cuenta en este arriendo. MUY_CORTO: duró menos de 3 meses. PASO_EL_PLAZO: son 60 días después de terminar. Nunca habla de la otra opinión.',
  })
  por_que_no!: PorQueNo | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-03-01',
    description: 'El último día para opinar; null si no ha terminado.',
  })
  hasta!: string | null;

  @ApiProperty({
    description: 'Para mostrar antes de enviar.',
    example: 'Solo la ve quien vivió ahí.',
  })
  quien_la_ve!: string;
}

export class OpinionRespondidaDto {
  @ApiProperty({ type: () => OpinionDelLugarDto })
  respuestas!: OpinionDelLugarDto;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'En marzo se cambió toda la tubería.',
    description: 'Lo que respondió quien arrienda.',
  })
  respuesta!: string | null;
}

export class OpinionPorResponderDto extends OpinionRespondidaDto {
  @ApiProperty({ description: 'Se responde una sola vez.' })
  puedes_responder!: boolean;
}

export class OpinionDeTiDto {
  @ApiProperty({ type: () => OpinionDelArriendoDto })
  respuestas!: OpinionDelArriendoDto;
}

/** Lo que ve quien vivió ahí. */
export class OpinionesDeQuienViveDto extends SiPuedesOpinarDto {
  @ApiProperty({
    description:
      '`true`: nadie más ha vivido ahí con un arriendo en RentCheck, así que cualquiera puede saber de quién es la opinión. Se avisa antes de enviar.',
  })
  te_pueden_reconocer!: boolean;

  @ApiProperty({ type: () => TuOpinionDelLugarDto, nullable: true })
  tuya!: TuOpinionDelLugarDto | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Lo que respondió quien arrienda a la tuya.',
  })
  te_respondieron!: string | null;

  @ApiProperty({
    type: () => OpinionDeTiDto,
    nullable: true,
    description:
      'Lo que opinó de ti quien arrienda. Solo la ves tú. null mientras no haya salido, sin decir si existe.',
  })
  la_de_la_otra_parte!: OpinionDeTiDto | null;
}

/** Lo que ve quien arrienda. */
export class OpinionesDeQuienArriendaDto extends SiPuedesOpinarDto {
  @ApiProperty({ type: () => TuOpinionDelArriendoDto, nullable: true })
  tuya!: TuOpinionDelArriendoDto | null;

  @ApiProperty({
    type: () => OpinionPorResponderDto,
    nullable: true,
    description:
      'Lo que opinó del lugar quien vivió ahí. null mientras no haya salido, sin decir si existe.',
  })
  la_de_la_otra_parte!: OpinionPorResponderDto | null;
}

/** Lo público: sin nombres, fechas, ids ni totales. */
export class OpinionesDelLugarDto {
  @ApiProperty({
    type: () => [OpinionRespondidaDto],
    description:
      'Van ordenadas por lo que dicen, no por cuándo llegaron. No las cuentes ni saques promedios: no son un puntaje.',
  })
  opiniones!: OpinionRespondidaDto[];
}
