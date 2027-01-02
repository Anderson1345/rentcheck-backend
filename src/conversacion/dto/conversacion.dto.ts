import { ApiProperty } from '@nestjs/swagger';
import {
  CodeudorPresentacion,
  EstadoConversacion,
  EstadoVisita,
  MascotaPresentacion,
  MotivoCierreConversacion,
  TipoUnidad,
} from '@prisma/client';
import { ContratoUnidoDto } from '../contrato/contrato-conversacion.dto';
import { QUE_TOCA, type QueToca } from '../que-toca';

export const MENSAJE_BORRADO = 'Mensaje borrado';

export class MensajeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  /** Lo escribió quien mira. */
  @ApiProperty()
  mio!: boolean;

  @ApiProperty({ example: '¿Puedo ir a verlo el sábado?' })
  texto!: string;

  @ApiProperty({
    description: `Quien lo escribió cerró su cuenta: \`texto\` dice «${MENSAJE_BORRADO}».`,
  })
  borrado!: boolean;

  @ApiProperty()
  creado_en!: Date;
}

export class PresentacionDto {
  /** Como `mascota`, null si el lugar no es vivienda: ahí no se pregunta. */
  @ApiProperty({ type: Number, nullable: true, example: 2 })
  personas!: number | null;

  @ApiProperty({
    enum: MascotaPresentacion,
    enumName: 'MascotaPresentacion',
    nullable: true,
  })
  mascota!: MascotaPresentacion | null;

  @ApiProperty({
    enum: CodeudorPresentacion,
    enumName: 'CodeudorPresentacion',
    nullable: true,
  })
  codeudor!: CodeudorPresentacion | null;

  @ApiProperty({ type: String, nullable: true, example: '2027-03-01' })
  mudanza_desde!: string | null;
}

export class QuienBuscaDto extends PresentacionDto {
  @ApiProperty({
    example: 'Hermenegildo',
    description:
      'El primer nombre, o «Cuenta cerrada». Lo demás es null solo si cerró su cuenta.',
  })
  nombre!: string;
}

class VisitaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: EstadoVisita, enumName: 'EstadoVisita' })
  estado!: EstadoVisita;

  /** Los que se propusieron, en orden. Alguno puede haber pasado ya. */
  @ApiProperty({ type: [Date] })
  horarios!: Date[];

  @ApiProperty({ type: Date, nullable: true })
  escogido!: Date | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'null si no está cancelada.',
  })
  cancelada_por_ti!: boolean | null;
}

export class VisitaDeQuienArriendaDto extends VisitaDto {
  @ApiProperty({ type: String, nullable: true, example: 'Rosalba' })
  recibe!: string | null;

  @ApiProperty({
    type: [Date],
    description:
      'De los horarios de esta visita, a cuáles ya tienes otra visita confirmada a la misma hora. Se permite; es para que lo sepas.',
  })
  con_otra_visita!: Date[];
}

export class LugarDeLaVisitaDto {
  @ApiProperty({ example: 'Calle 1 # 2-3' })
  direccion!: string;

  @ApiProperty({ example: 'Bogotá' })
  ciudad!: string;

  @ApiProperty({
    example: 'Apto 301',
    description: 'Cómo llama al lugar quien lo arrienda.',
  })
  nombre!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Rosalba, o el portero si no estoy',
  })
  recibe!: string | null;
}

export class VisitaDeQuienBuscaDto extends VisitaDto {
  @ApiProperty({
    type: () => LugarDeLaVisitaDto,
    nullable: true,
    description:
      'Solo con la visita CONFIRMADA. En cualquier otro estado es null, también si estuvo confirmada y se canceló.',
  })
  lugar!: LugarDeLaVisitaDto | null;
}

class ConversacionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: EstadoConversacion, enumName: 'EstadoConversacion' })
  estado!: EstadoConversacion;

  @ApiProperty({
    enum: MotivoCierreConversacion,
    enumName: 'MotivoCierreConversacion',
    nullable: true,
  })
  motivo_cierre!: MotivoCierreConversacion | null;

  @ApiProperty({ type: Date, nullable: true })
  cerrada_en!: Date | null;

  /** Cuándo preguntó. */
  @ApiProperty()
  creado_en!: Date;

  @ApiProperty({ type: () => MensajeDto, nullable: true })
  ultimo_mensaje!: MensajeDto | null;

  @ApiProperty({ example: 2 })
  sin_leer!: number;

  @ApiProperty({
    enum: QUE_TOCA,
    enumName: 'QueTocaConversacion',
    description: 'Lo que te toca hacer a ti.',
  })
  toca!: QueToca;

  @ApiProperty({
    type: () => ContratoUnidoDto,
    nullable: true,
    description:
      'El contrato que salió de esta conversación. null si no hay o si se canceló.',
  })
  contrato!: ContratoUnidoDto | null;

  @ApiProperty({
    description:
      'Solo el bloqueo que pusiste tú. Se pone y se quita en `.../bloqueo`.',
  })
  la_bloqueaste!: boolean;

  @ApiProperty({
    description: 'Dejaste ver tu WhatsApp en esta conversación.',
  })
  compartiste_whatsapp!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: 'El de la otra persona, si lo compartió aquí.',
  })
  whatsapp!: string | null;
}

export class AnuncioDeQuienArriendaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'K7M2QX9A' })
  codigo!: string;

  @ApiProperty({ example: 'Apartamento de 2 habitaciones' })
  titulo!: string;

  @ApiProperty({ format: 'uuid' })
  unidad_id!: string;

  @ApiProperty({ example: 'Apto 301' })
  unidad!: string;
}

export class ConversacionDeQuienArriendaDto extends ConversacionDto {
  @ApiProperty({ type: () => AnuncioDeQuienArriendaDto })
  anuncio!: AnuncioDeQuienArriendaDto;

  @ApiProperty({ type: () => QuienBuscaDto })
  quien_busca!: QuienBuscaDto;

  @ApiProperty({
    type: () => VisitaDeQuienArriendaDto,
    nullable: true,
    description: 'La última que propusiste.',
  })
  visita!: VisitaDeQuienArriendaDto | null;
}

export const ESTADOS_DEL_ANUNCIO = [
  'VISIBLE',
  'YA_SE_ARRENDO',
  'NO_DISPONIBLE',
] as const;

export class AnuncioDeQuienBuscaDto {
  @ApiProperty({ example: 'K7M2QX9A' })
  codigo!: string;

  @ApiProperty({
    enum: ESTADOS_DEL_ANUNCIO,
    description: 'Si no es VISIBLE, no hay foto ni valor.',
  })
  estado!: (typeof ESTADOS_DEL_ANUNCIO)[number];

  @ApiProperty({ type: String, nullable: true, example: null })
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
    type: String,
    nullable: true,
    description: 'Pequeña y con dirección que vence.',
  })
  foto_url!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 1_650_000_00,
    description: 'Al mes, con todo.',
  })
  total_centavos!: number | null;

  @ApiProperty({
    example: 'Rosalba',
    description: 'El primer nombre de quien arrienda, o «Cuenta cerrada».',
  })
  arrienda!: string;
}

export class ConversacionDeQuienBuscaDto extends ConversacionDto {
  @ApiProperty({ type: () => AnuncioDeQuienBuscaDto })
  anuncio!: AnuncioDeQuienBuscaDto;

  /** Lo que contaste al preguntar. */
  @ApiProperty({ type: () => PresentacionDto })
  presentacion!: PresentacionDto;

  @ApiProperty({
    type: () => VisitaDeQuienBuscaDto,
    nullable: true,
    description: 'La última que te propusieron.',
  })
  visita!: VisitaDeQuienBuscaDto | null;
}

const PAGINA = {
  type: String,
  nullable: true,
  description: 'null si no hay más.',
} as const;

export class PaginaDeQuienArriendaDto {
  @ApiProperty({
    type: () => [ConversacionDeQuienArriendaDto],
    description:
      'Por anuncio, el más nuevo primero, y en cada uno por orden de llegada.',
  })
  items!: ConversacionDeQuienArriendaDto[];

  @ApiProperty(PAGINA)
  siguiente_cursor!: string | null;
}

export class PaginaDeQuienBuscaDto {
  @ApiProperty({
    type: () => [ConversacionDeQuienBuscaDto],
    description: 'La del último mensaje, primero.',
  })
  items!: ConversacionDeQuienBuscaDto[];

  @ApiProperty(PAGINA)
  siguiente_cursor!: string | null;
}

export interface LosMensajes {
  mensajes: MensajeDto[];
  siguiente_cursor: string | null;
  hay_mas_nuevos: boolean;
  aviso_no_pagues: boolean;
}

const MENSAJES = {
  type: () => [MensajeDto],
  description: 'Del más viejo al más nuevo.',
};
const HACIA_ATRAS = {
  type: String,
  nullable: true,
  description:
    'Para pedir los de más atrás con `cursor`; null si no hay. Con `despues_de` siempre es null.',
};
const MAS_NUEVOS = {
  description:
    'Con `despues_de`: quedaron más nuevos sin traer; vuelve a pedir desde el último.',
};
const NO_PAGUES = {
  description:
    'Alguien habló de anticipo, separar, consignar o una billetera y todavía no hay contrato: muestra «No pagues nada antes de firmar».',
};

export class DetalleDeQuienArriendaDto
  extends ConversacionDeQuienArriendaDto
  implements LosMensajes
{
  @ApiProperty(MENSAJES)
  mensajes!: MensajeDto[];

  @ApiProperty(HACIA_ATRAS)
  siguiente_cursor!: string | null;

  @ApiProperty(MAS_NUEVOS)
  hay_mas_nuevos!: boolean;

  @ApiProperty(NO_PAGUES)
  aviso_no_pagues!: boolean;
}

export class DetalleDeQuienBuscaDto
  extends ConversacionDeQuienBuscaDto
  implements LosMensajes
{
  @ApiProperty(MENSAJES)
  mensajes!: MensajeDto[];

  @ApiProperty(HACIA_ATRAS)
  siguiente_cursor!: string | null;

  @ApiProperty(MAS_NUEVOS)
  hay_mas_nuevos!: boolean;

  @ApiProperty(NO_PAGUES)
  aviso_no_pagues!: boolean;
}
