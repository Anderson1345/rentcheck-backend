import { ApiProperty } from '@nestjs/swagger';
import { MotivoCierreAnuncio } from '@prisma/client';
import {
  type FaltaDeFicha,
  FALTAS_POSIBLES,
} from '../../inmueble/ficha/ficha.util';
import {
  FALTAS_DEL_ANUNCIO,
  RAZONES_FOTO_NO_SALE,
  RAZONES_NO_SE_VE,
  type RazonFotoNoSale,
  type RazonNoSeVe,
  SITUACIONES_ANUNCIO,
  type SituacionAnuncio,
} from '../tipos';
import { FotoPublicaDto, TotalDelMesDto } from './anuncio-publico.dto';

// Lo que ve quien publica. Nada de aquí es público.

export type FaltaParaPublicar =
  FaltaDeFicha | (typeof FALTAS_DEL_ANUNCIO)[number];
export const FALTAS_PARA_PUBLICAR: FaltaParaPublicar[] = [
  ...FALTAS_POSIBLES,
  ...FALTAS_DEL_ANUNCIO,
];

/** Oculto por reportes. Nunca dice quién reportó ni cuántas personas. */
export class RevisionDelAnuncioDto {
  @ApiProperty()
  desde!: Date;

  /** Lo que ya escribió quien publicó para contar su versión. Se escribe una sola vez. */
  @ApiProperty({ type: String, nullable: true })
  explicacion!: string | null;

  @ApiProperty()
  puede_explicar!: boolean;
}

export class FotoQueNoSaleDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Sala' })
  espacio!: string;

  @ApiProperty({
    enum: RAZONES_FOTO_NO_SALE,
    enumName: 'RazonFotoNoSale',
    description:
      'CON_UBICACION: trae los datos de dónde se tomó. Se le quitan al publicar; si el anuncio ya está publicado, es que no se pudo y conviene subirla otra vez.',
  })
  razon!: RazonFotoNoSale;
}

export class AnuncioPropioDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'K7M2QX9A' })
  codigo!: string;

  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty()
  unidad_id!: string;

  /** Cómo le dice quien arrienda. No sale en el anuncio. */
  @ApiProperty()
  unidad_nombre!: string;

  /** VISIBLE no basta para que se vea: mira `se_ve` y `no_se_ve_por`. */
  @ApiProperty({ enum: SITUACIONES_ANUNCIO, enumName: 'SituacionAnuncio' })
  situacion!: SituacionAnuncio;

  /** Si alguien que busca lo encuentra en este momento. */
  @ApiProperty()
  se_ve!: boolean;

  /** Lo que cambió en el lugar y no lo deja ver. Vacío si el lugar está en orden. */
  @ApiProperty({
    enum: RAZONES_NO_SE_VE,
    enumName: 'RazonNoSeVe',
    isArray: true,
  })
  no_se_ve_por!: RazonNoSeVe[];

  /** El que se muestra: el escrito o el armado. */
  @ApiProperty({ example: 'Apartamento de 2 habitaciones' })
  titulo!: string;

  /** Null si nadie escribió uno. */
  @ApiProperty({ type: String, nullable: true })
  titulo_escrito!: string | null;

  @ApiProperty({ type: String, nullable: true })
  descripcion!: string | null;

  /** La primera que sale; null si ninguna. */
  @ApiProperty({ type: () => FotoPublicaDto, nullable: true })
  foto!: FotoPublicaDto | null;

  /** Fotos de la ficha que no salen en el anuncio, y por qué. */
  @ApiProperty({ type: () => [FotoQueNoSaleDto] })
  fotos_que_no_salen!: FotoQueNoSaleDto[];

  @ApiProperty({ type: () => TotalDelMesDto })
  al_mes!: TotalDelMesDto;

  @ApiProperty({ type: String, nullable: true, example: '2027-03-01' })
  libre_desde!: string | null;

  @ApiProperty()
  publicado_en!: Date;

  /** La última vez que quien arrienda dijo que sigue libre. */
  @ApiProperty()
  confirmado_en!: Date;

  /** Cuándo deja de verse si nadie confirma; null si está pausado o cerrado. */
  @ApiProperty({ type: Date, nullable: true })
  vence_en!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  cerrado_en!: Date | null;

  @ApiProperty({
    enum: MotivoCierreAnuncio,
    enumName: 'MotivoCierreAnuncio',
    nullable: true,
  })
  motivo_cierre!: MotivoCierreAnuncio | null;

  /** Null si nadie lo está revisando. */
  @ApiProperty({ type: () => RevisionDelAnuncioDto, nullable: true })
  revision!: RevisionDelAnuncioDto | null;

  /** Cuántas personas han preguntado. */
  @ApiProperty()
  preguntaron!: number;

  /** Cuántas escribieron de últimas y esperan que les respondan. */
  @ApiProperty()
  esperan_respuesta!: number;
}

export class AnuncioDeUnidadDto {
  /** El que está sin cerrar; null si no hay. */
  @ApiProperty({ type: () => AnuncioPropioDto, nullable: true })
  anuncio!: AnuncioPropioDto | null;

  /** Lo que falta para poder publicar. */
  @ApiProperty({
    enum: FALTAS_PARA_PUBLICAR,
    enumName: 'FaltaParaPublicar',
    isArray: true,
  })
  faltan!: FaltaParaPublicar[];

  /** Hay un contrato en curso sin salida segura, o uno por empezar: 409 `UNIDAD_OCUPADA` al publicar. */
  @ApiProperty()
  ocupada!: boolean;

  /** Lo que diría el anuncio; null si ya está libre o si está ocupada. */
  @ApiProperty({ type: String, nullable: true, example: '2027-03-01' })
  libre_desde!: string | null;

  /** Qué decirle a quien arrienda cuando falta `matricula_arrendador`; null si no falta. */
  @ApiProperty({ type: String, nullable: true })
  aviso_matricula!: string | null;

  /** Fotos de la ficha que no salen en el anuncio, y por qué. */
  @ApiProperty({ type: () => [FotoQueNoSaleDto] })
  fotos_que_no_salen!: FotoQueNoSaleDto[];
}
