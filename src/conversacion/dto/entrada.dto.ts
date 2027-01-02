import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CodeudorPresentacion,
  EstadoConversacion,
  MascotaPresentacion,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const MAXIMO_TEXTO_MENSAJE = 1000;
export const MAXIMO_HORARIOS = 3;
const MAXIMO_RECIBE = 80;
const MAXIMO_PERSONAS = 20;

/** La base no recibe el carácter nulo. */
const recortado = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replaceAll('\0', '').trim() : value;

const INSTANTE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
/** Sin zona horaria, «a las 10» serían las 10 del servidor: no se acepta. */
const aInstante = (valor: unknown): unknown =>
  typeof valor === 'string' && INSTANTE.test(valor) ? new Date(valor) : valor;
const NO_ES_INSTANTE =
  'debe ser una fecha con hora y zona, como 2027-03-06T10:00:00-05:00';

export class EscribirMensajeDto {
  @ApiProperty({
    maxLength: MAXIMO_TEXTO_MENSAJE,
    example: '¿Puedo ir a verlo el sábado?',
  })
  @Transform(recortado)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_TEXTO_MENSAJE)
  texto!: string;
}

const SOLO_EN_VIVIENDA =
  'Obligatorio en vivienda. En un local o un parqueadero no se pregunta: si llega, no se guarda.';

export class PreguntarDto {
  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAXIMO_PERSONAS,
    example: 2,
    description: `Cuántas personas van a vivir. ${SOLO_EN_VIVIENDA}`,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAXIMO_PERSONAS)
  personas?: number;

  @ApiPropertyOptional({
    enum: MascotaPresentacion,
    enumName: 'MascotaPresentacion',
    description: SOLO_EN_VIVIENDA,
  })
  @IsOptional()
  @IsEnum(MascotaPresentacion)
  mascota?: MascotaPresentacion;

  @ApiProperty({ enum: CodeudorPresentacion, enumName: 'CodeudorPresentacion' })
  @IsEnum(CodeudorPresentacion)
  codeudor!: CodeudorPresentacion;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2027-03-01',
    description: 'Desde qué día se mudaría: de hoy a un año.',
  })
  @Type(() => Date)
  @IsDate()
  mudanza_desde!: Date;

  @ApiProperty({
    maxLength: MAXIMO_TEXTO_MENSAJE,
    example: 'Hola, ¿todavía está libre?',
  })
  @Transform(recortado)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_TEXTO_MENSAJE)
  mensaje!: string;
}

/** Lo que en vivienda es obligatorio. Solo se sabe si es vivienda al leer el anuncio: por eso va aparte (BK4 J1). */
export class QuienVaAVivirDto {
  @IsInt()
  @Min(1)
  @Max(MAXIMO_PERSONAS)
  personas!: number;

  @IsEnum(MascotaPresentacion)
  mascota!: MascotaPresentacion;
}

export class MarcarLeidaDto {
  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description:
      'El último mensaje que se alcanzó a ver: los que llegaron después siguen sin leer. Sin él, queda leída toda.',
  })
  @IsOptional()
  @IsUUID()
  hasta?: string;
}

export class ProponerVisitaDto {
  @ApiProperty({
    type: [String],
    format: 'date-time',
    minItems: 1,
    maxItems: MAXIMO_HORARIOS,
    example: ['2027-03-06T10:00:00-05:00', '2027-03-07T15:30:00-05:00'],
    description:
      'De 1 a 3 horarios distintos, con zona horaria, de una hora en adelante y hasta 30 días. Los segundos se quitan.',
  })
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map(aInstante) : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAXIMO_HORARIOS)
  @IsDate({ each: true, message: `cada horario ${NO_ES_INSTANTE}` })
  horarios!: Date[];

  @ApiProperty({
    maxLength: MAXIMO_RECIBE,
    example: 'Rosalba, o el portero si no estoy',
    description:
      'Quién recibe. Quien busca lo ve solo con la visita confirmada.',
  })
  @Transform(recortado)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_RECIBE)
  recibe!: string;
}

export class EscogerHorarioDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2027-03-06T15:00:00.000Z',
    description: 'Uno de los `horarios` de esa visita, tal como llegó.',
  })
  @Transform(({ value }: { value: unknown }) => aInstante(value))
  @IsDate({ message: `horario ${NO_ES_INSTANTE}` })
  horario!: Date;
}

/** Los cursores no llevan `@IsUUID`: uno dañado responde lo mismo que uno de otra conversación. */
class ListaQueryDto {
  @ApiPropertyOptional({ enum: EstadoConversacion })
  @IsOptional()
  @IsEnum(EstadoConversacion)
  estado?: EstadoConversacion;

  @ApiPropertyOptional({ description: 'El `siguiente_cursor` de la anterior.' })
  @IsOptional()
  @IsString()
  cursor?: string;
}

export class ListaDeQuienBuscaQueryDto extends ListaQueryDto {}

export class ListaDeQuienArriendaQueryDto extends ListaQueryDto {
  @ApiPropertyOptional({ description: 'Solo las de este anuncio.' })
  @IsOptional()
  @IsUUID()
  anuncio_id?: string;
}

export class DetalleQueryDto {
  @ApiPropertyOptional({
    description:
      'El `siguiente_cursor` de la respuesta anterior: trae los mensajes de más atrás.',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({
    description:
      'El id del último mensaje que ya se tiene: trae solo los que llegaron después. No va con `cursor`.',
  })
  @IsOptional()
  @IsString()
  despues_de?: string;
}
