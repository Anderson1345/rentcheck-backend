import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  EstadoParte,
  MedioPago,
  MetodoReparto,
  MotivoReclamoParte,
  ResolucionReclamo,
  TipoServicio,
} from '@prisma/client';
import { MedioEscrito } from '../../../common/medio-escrito';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../../common/dinero.constants';
import { TextoOpcional } from '../../../pago/dto/texto-corto';
import { FacturaServicioDto } from '../../dto/servicio.dto';

const MAXIMO_PARTICIPANTES = 100;
export const MAXIMO_TEXTO_RECLAMO = 500;

export class ParticipanteDto {
  /** Sin él, es quien arrienda: puede participar con su propio peso. */
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsUUID()
  unidad_id?: string | null;

  /** Personas (entero) o porcentaje (hasta dos decimales). En PARTES_IGUALES no se mira. */
  @ApiPropertyOptional({ type: Number, minimum: 0, maximum: 1000 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  peso?: number;
}

export class CrearReglaDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  @IsEnum(TipoServicio)
  servicio!: TipoServicio;

  @ApiProperty({ enum: MetodoReparto, enumName: 'MetodoReparto' })
  @IsEnum(MetodoReparto)
  metodo!: MetodoReparto;

  @ApiProperty({ type: () => [ParticipanteDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAXIMO_PARTICIPANTES)
  @ArrayUnique((p: ParticipanteDto) => p?.unidad_id ?? null)
  @ValidateNested({ each: true })
  @Type(() => ParticipanteDto)
  participantes!: ParticipanteDto[];

  /** AAAA-MM. Sin él, este mes. Un mes pasado no cambia. */
  @ApiPropertyOptional({ type: String, example: '2026-12' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'Escribe el mes como AAAA-MM.',
  })
  desde?: string;
}

/** Cambios solo para esta factura. Sin nada, la regla del mes. */
export class AjusteRepartoDto {
  /** Va junto con `participantes`. */
  @ApiPropertyOptional({ enum: MetodoReparto, enumName: 'MetodoReparto' })
  @IsOptional()
  @IsEnum(MetodoReparto)
  metodo?: MetodoReparto;

  @ApiPropertyOptional({ type: () => [ParticipanteDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAXIMO_PARTICIPANTES)
  @ArrayUnique((p: ParticipanteDto) => p?.unidad_id ?? null)
  @ValidateNested({ each: true })
  @Type(() => ParticipanteDto)
  participantes?: ParticipanteDto[];

  /** El valor correcto de la factura, si se escribió mal. */
  @ApiPropertyOptional({ minimum: 1, description: 'En centavos.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  valor_centavos?: number;
}

export class ConfirmarRepartoDto extends AjusteRepartoDto {
  /** La de la vista previa. Si algo cambió desde entonces, responde 409 y no manda nada. */
  @ApiProperty()
  @IsString()
  @Matches(/^[0-9a-f]{64}$/, { message: 'La huella no es válida.' })
  huella!: string;
}

export class MarcarParteDto {
  @ApiPropertyOptional({ enum: MedioPago, enumName: 'MedioPago' })
  @IsOptional()
  @MedioEscrito()
  medio?: MedioPago;
}

export class ReclamarParteDto {
  @ApiProperty({ enum: MotivoReclamoParte, enumName: 'MotivoReclamoParte' })
  @IsEnum(MotivoReclamoParte)
  motivo!: MotivoReclamoParte;

  @TextoOpcional(MAXIMO_TEXTO_RECLAMO, 'Obligatorio con el motivo OTRO.')
  texto?: string;
}

export class RechazarReclamoDto {
  @TextoOpcional(MAXIMO_TEXTO_RECLAMO, 'Obligatoria: por qué queda igual.')
  explicacion?: string;
}

// ---- Lo que ve quien arrienda ----

export class ParticipanteReglaDto {
  @ApiProperty({ type: String, nullable: true })
  unidad_id!: string | null;

  /** `null` si es quien arrienda. */
  @ApiProperty({ type: String, nullable: true })
  unidad!: string | null;

  @ApiProperty()
  peso!: number;
}

export class ReglaRepartoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: MetodoReparto, enumName: 'MetodoReparto' })
  metodo!: MetodoReparto;

  @ApiProperty({ example: '2026-12' })
  desde!: string;

  /** Si es la que rige este mes. */
  @ApiProperty()
  rige_hoy!: boolean;

  @ApiProperty({ type: () => [ParticipanteReglaDto] })
  participantes!: ParticipanteReglaDto[];
}

export class ParteVistaPreviaDto {
  /** `null` si es quien arrienda. */
  @ApiProperty({ type: String, nullable: true })
  contrato_id!: string | null;

  @ApiProperty({ type: String, nullable: true })
  unidad!: string | null;

  @ApiProperty()
  peso!: number;

  @ApiProperty()
  valor_centavos!: number;

  /** Lo que tenía en el reparto anterior. `null` si no estaba. */
  @ApiProperty({ type: Number, nullable: true })
  valor_anterior_centavos!: number | null;

  @ApiProperty()
  entregado_centavos!: number;

  /** Lo que falta (positivo) o lo que dio de más (negativo). */
  @ApiProperty()
  diferencia_centavos!: number;
}

export const MOTIVOS_NO_PARTICIPA = ['SIN_ARRIENDO', 'NO_SE_REPARTE'] as const;

export class NoParticipaDto {
  @ApiProperty()
  unidad!: string;

  /** SIN_ARRIENDO: nadie vivía ahí ese mes. NO_SE_REPARTE: ese mes el servicio se pagaba de otra forma. */
  @ApiProperty({ enum: MOTIVOS_NO_PARTICIPA })
  motivo!: (typeof MOTIVOS_NO_PARTICIPA)[number];

  /**
   * Si quien arrienda paga lo de esa unidad: sin arriendo, por porcentaje y por partes iguales. Su peso ya va sumado en
   * la parte de quien arrienda.
   */
  @ApiProperty()
  la_asume_quien_arrienda!: boolean;
}

export class VistaPreviaRepartoDto {
  @ApiProperty()
  factura_id!: string;

  @ApiProperty()
  valor_centavos!: number;

  /** Deuda vieja de la factura: no se reparte. */
  @ApiProperty()
  deuda_anterior_centavos!: number;

  @ApiProperty({ enum: MetodoReparto, enumName: 'MetodoReparto' })
  metodo!: MetodoReparto;

  /** `false`: es igual al que ya se mandó. */
  @ApiProperty()
  cambia!: boolean;

  /** Se manda tal cual al confirmar. */
  @ApiProperty()
  huella!: string;

  @ApiProperty({ type: () => [ParteVistaPreviaDto] })
  partes!: ParteVistaPreviaDto[];

  /** Están en la regla y este mes no participan. */
  @ApiProperty({ type: () => [NoParticipaDto] })
  no_participan!: NoParticipaDto[];
}

export class ReclamoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: MotivoReclamoParte, enumName: 'MotivoReclamoParte' })
  motivo!: MotivoReclamoParte;

  @ApiProperty({ type: String, nullable: true })
  texto!: string | null;

  /** URL firmada; null si no hay foto o no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;

  @ApiProperty()
  creado_en!: Date;

  @ApiProperty({ type: Date, nullable: true })
  resuelto_en!: Date | null;

  @ApiProperty({
    enum: ResolucionReclamo,
    enumName: 'ResolucionReclamo',
    nullable: true,
  })
  resolucion!: ResolucionReclamo | null;

  @ApiProperty({ type: String, nullable: true })
  explicacion!: string | null;
}

export class ParteDto extends ParteVistaPreviaDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: EstadoParte, enumName: 'EstadoParte' })
  estado!: EstadoParte;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago', nullable: true })
  medio!: MedioPago | null;

  /** Cuándo dijo que la dio. */
  @ApiProperty({ type: Date, nullable: true })
  dicha_en!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  recibida_en!: Date | null;

  @ApiProperty({ type: () => [ReclamoDto] })
  reclamos!: ReclamoDto[];
}

export class RepartoDto {
  @ApiProperty({ type: () => FacturaServicioDto })
  factura!: FacturaServicioDto;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: MetodoReparto, enumName: 'MetodoReparto' })
  metodo!: MetodoReparto;

  @ApiProperty()
  enviado_en!: Date;

  /** Lo que ya se recibió de las unidades. No cuenta lo que asume quien arrienda. */
  @ApiProperty()
  total_recibido_centavos!: number;

  @ApiProperty()
  total_por_recibir_centavos!: number;

  @ApiProperty({ type: () => [ParteDto] })
  partes!: ParteDto[];
}

// ---- Lo que ve quien vive ahí ----

export const QUIENES_REPARTO = ['TU', 'OTRA_UNIDAD', 'QUIEN_ARRIENDA'] as const;

/** De los demás solo el peso: ni nombres, ni ids, ni cuál unidad, ni cuánto les toca. */
export class QuienRepartoDto {
  @ApiProperty({ enum: QUIENES_REPARTO })
  quien!: (typeof QUIENES_REPARTO)[number];

  @ApiProperty()
  peso!: number;
}

export class ReglaDelInquilinoDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ enum: MetodoReparto, enumName: 'MetodoReparto' })
  metodo!: MetodoReparto;

  @ApiProperty({ example: '2026-12' })
  desde!: string;

  @ApiProperty()
  rige_hoy!: boolean;

  @ApiProperty({ type: () => [QuienRepartoDto] })
  participantes!: QuienRepartoDto[];
}

export class MiParteDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: () => FacturaServicioDto })
  factura!: FacturaServicioDto;

  @ApiProperty({ enum: MetodoReparto, enumName: 'MetodoReparto' })
  metodo!: MetodoReparto;

  /** Más de 1: el reparto cambió después de mandarse. */
  @ApiProperty()
  version!: number;

  /** Lo que me tocaba antes del último cambio. */
  @ApiProperty({ type: Number, nullable: true })
  valor_anterior_centavos!: number | null;

  @ApiProperty({ type: () => [QuienRepartoDto] })
  participantes!: QuienRepartoDto[];

  @ApiProperty()
  peso!: number;

  @ApiProperty()
  valor_centavos!: number;

  /** La cuenta en palabras. */
  @ApiProperty({ example: '3 de 8 personas de $120.000 son $45.000.' })
  calculo!: string;

  @ApiProperty({ enum: EstadoParte, enumName: 'EstadoParte' })
  estado!: EstadoParte;

  @ApiProperty()
  entregado_centavos!: number;

  /** Lo que falta (positivo) o lo que di de más (negativo). */
  @ApiProperty()
  diferencia_centavos!: number;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago', nullable: true })
  medio!: MedioPago | null;

  @ApiProperty({ type: Date, nullable: true })
  dicha_en!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  recibida_en!: Date | null;

  /** Solo los míos. */
  @ApiProperty({ type: () => [ReclamoDto] })
  reclamos!: ReclamoDto[];
}
