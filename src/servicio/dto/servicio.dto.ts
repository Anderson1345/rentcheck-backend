import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ModoServicio,
  MotivoAnulacionFactura,
  RolSolicitante,
  TipoServicio,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import type { ComprobanteTipo } from '../../common/comprobante-tipo.util';
import { NoEsFechaFutura } from '../../common/validadores-fecha';
import { TextoOpcional } from '../../pago/dto/texto-corto';
import { ESTADOS_AL_DIA, type EstadoAlDia } from '../al-dia.util';

const MAXIMO_NUMERO = 40;
export const MAXIMO_MENSAJE_FACTURA = 200;

const MENSAJE_MES = 'Escribe el mes como AAAA-MM.';

function Mes(opcional = false) {
  const opciones = {
    type: String,
    example: '2026-12',
    description: 'AAAA-MM.',
  };
  return applyDecorators(
    opcional ? ApiPropertyOptional(opciones) : ApiProperty(opciones),
    ...(opcional ? [IsOptional()] : []),
    Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: MENSAJE_MES }),
  );
}

function DiaOpcional(description: string) {
  return applyDecorators(
    ApiPropertyOptional({ type: String, format: 'date', description }),
    IsOptional(),
    Type(() => Date),
    IsDate(),
  );
}

export class MesQueryDto {
  /** Sin él, el mes actual. */
  @Mes(true)
  mes?: string;
}

// ---- Quién paga cada servicio ----

export class ConfigurarServicioDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  @IsEnum(TipoServicio)
  servicio!: TipoServicio;

  /** SE_REPARTE no aplica a la administración. */
  @ApiProperty({ enum: ModoServicio, enumName: 'ModoServicio' })
  @IsEnum(ModoServicio)
  modo!: ModoServicio;

  @TextoOpcional(
    MAXIMO_NUMERO,
    'Número de cuenta o de contrato con la empresa.',
  )
  numero_cuenta?: string;
}

export class ConfigurarServiciosDto {
  @ApiProperty({ type: () => [ConfigurarServicioDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique((s: ConfigurarServicioDto) => s?.servicio)
  @ValidateNested({ each: true })
  @Type(() => ConfigurarServicioDto)
  servicios!: ConfigurarServicioDto[];

  /** Desde qué mes rige. Sin él, el actual. Un mes pasado no se puede cambiar. */
  @Mes(true)
  desde?: string;
}

export class ReglaServicioDto {
  @ApiProperty({ enum: ModoServicio, enumName: 'ModoServicio' })
  modo!: ModoServicio;

  /** Para el inquilino, solo si le toca pagarlo a él. */
  @ApiProperty({ type: String, nullable: true })
  numero_cuenta!: string | null;

  @ApiProperty({ example: '2026-12' })
  desde!: string;
}

export class ServicioDeUnidadDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  /** Lo que rige este mes. `null` si no se ha dicho. */
  @ApiProperty({ type: () => ReglaServicioDto, nullable: true })
  actual!: ReglaServicioDto | null;

  /** Lo que ya está dicho para los meses que vienen. */
  @ApiProperty({ type: () => [ReglaServicioDto] })
  proximos!: ReglaServicioDto[];
}

export class ServiciosDeUnidadDto {
  @ApiProperty()
  unidad_id!: string;

  @ApiProperty({ type: () => [ServicioDeUnidadDto] })
  servicios!: ServicioDeUnidadDto[];
}

// ---- Facturas ----

export class SubirFacturaDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  @IsEnum(TipoServicio)
  servicio!: TipoServicio;

  /** Mes de la cuenta. */
  @Mes()
  mes!: string;

  /** Lo de este mes, sin la deuda anterior. */
  @ApiProperty({ minimum: 1, description: 'En centavos.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  valor_centavos!: number;

  /** Deuda vieja que trae la factura. Va aparte y nunca se suma. */
  @ApiPropertyOptional({ minimum: 0, default: 0, description: 'En centavos.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  deuda_anterior_centavos?: number;

  @DiaOpcional('Primer día del consumo.')
  consumo_desde?: Date;

  @DiaOpcional('Último día del consumo.')
  consumo_hasta?: Date;

  @TextoOpcional(
    MAXIMO_NUMERO,
    'Sin él, el que tenga el servicio de la unidad.',
  )
  numero_cuenta?: string;

  @TextoOpcional(
    MAXIMO_NUMERO,
    'Con él se reconoce una factura repetida, sin contar espacios, puntos ni guiones: «G-1» y «G1» son la misma.',
  )
  numero_factura?: string;

  @DiaOpcional('Hasta cuándo se puede pagar.')
  vence?: Date;

  /** Con esta fecha la factura entra ya pagada a la empresa. */
  @DiaOpcional('Día en que se pagó a la empresa. No puede ser futuro.')
  @NoEsFechaFutura()
  pagada_en?: Date;

  /** `true`: es otra factura aunque ya haya una del mismo servicio, mes y valor. */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }): unknown =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  confirmar_repetida?: boolean;
}

export class PagarFacturaDto {
  /** Obligatoria si nadie ha anotado el pago. */
  @DiaOpcional('Día en que se pagó a la empresa. No puede ser futuro.')
  @NoEsFechaFutura()
  pagada_en?: Date;
}

export class AnularFacturaDto {
  @ApiProperty({
    enum: MotivoAnulacionFactura,
    enumName: 'MotivoAnulacionFactura',
  })
  @IsEnum(MotivoAnulacionFactura)
  motivo!: MotivoAnulacionFactura;

  @TextoOpcional(MAXIMO_MENSAJE_FACTURA, 'Obligatorio con el motivo OTRO.')
  mensaje?: string;
}

export const ESTADOS_FACTURA = ['PAGADO', 'POR_CONFIRMAR', 'FALTA'] as const;

export class FacturaServicioDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ example: '2026-12' })
  mes!: string;

  /** `true`: llega una sola para varias unidades. */
  @ApiProperty()
  compartida!: boolean;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty()
  deuda_anterior_centavos!: number;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  consumo_desde!: Date | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  consumo_hasta!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  numero_cuenta!: string | null;

  /** Como se escribió al subirla. */
  @ApiProperty({ type: String, nullable: true, example: 'G-1' })
  numero_factura!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  vence!: Date | null;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  subida_por!: RolSolicitante;

  @ApiProperty()
  subida_en!: Date;

  /** Si la empresa ya recibió el pago. POR_CONFIRMAR: lo dijo quien vive ahí y no hay comprobante. */
  @ApiProperty({ enum: ESTADOS_FACTURA })
  estado!: (typeof ESTADOS_FACTURA)[number];

  @ApiProperty({ type: String, format: 'date', nullable: true })
  pagada_en!: Date | null;

  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  pago_anotado_por!: RolSolicitante | null;

  /** El pago a la empresa ya se comprobó: lo confirmó quien arrienda. Con comprobante basta el `estado`. */
  @ApiProperty()
  pago_confirmado!: boolean;

  @ApiProperty()
  con_comprobante!: boolean;

  /** Qué archivo es la foto; null si no hay. */
  @ApiProperty({
    enum: ['IMAGEN', 'PDF'],
    enumName: 'ComprobanteTipo',
    nullable: true,
  })
  foto_tipo!: ComprobanteTipo | null;

  /** Qué archivo es el comprobante; null si no hay. */
  @ApiProperty({
    enum: ['IMAGEN', 'PDF'],
    enumName: 'ComprobanteTipo',
    nullable: true,
  })
  comprobante_tipo!: ComprobanteTipo | null;

  /** URL firmada; null si no hay foto o no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;

  /** URL firmada; null si no hay comprobante o no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  comprobante_url!: string | null;

  @ApiProperty({ type: Date, nullable: true })
  anulada_en!: Date | null;

  @ApiProperty({
    enum: MotivoAnulacionFactura,
    enumName: 'MotivoAnulacionFactura',
    nullable: true,
  })
  motivo_anulacion!: MotivoAnulacionFactura | null;

  @ApiProperty({ type: String, nullable: true })
  mensaje_anulacion!: string | null;
}

// ---- El tablero del mes ----

export class ArriendoAlDiaDto {
  @ApiProperty({ enum: ESTADOS_AL_DIA, enumName: 'EstadoAlDia' })
  estado!: EstadoAlDia;

  @ApiProperty({ type: Number, nullable: true })
  valor_centavos!: number | null;

  /** Lo aprobado y sin desacuerdo abierto. */
  @ApiProperty()
  pagado_centavos!: number;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  vence!: Date | null;

  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  dicho_por!: RolSolicitante | null;

  @ApiProperty()
  con_comprobante!: boolean;

  /** Solo viene si el mes se paga en las cuotas de un acuerdo vigente. */
  @ApiPropertyOptional({ type: Boolean })
  en_acuerdo?: true;
}

export class ServicioAlDiaDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ enum: ModoServicio, enumName: 'ModoServicio' })
  modo!: ModoServicio;

  /** SIN_RECIBO: nadie ha subido nada; no quiere decir que deba. */
  @ApiProperty({ enum: ESTADOS_AL_DIA, enumName: 'EstadoAlDia' })
  estado!: EstadoAlDia;

  /** Suma de las facturas del mes, sin deuda anterior; si se reparte, solo su parte. `null` si no hay. */
  @ApiProperty({ type: Number, nullable: true })
  valor_centavos!: number | null;

  /** Quién anotó el pago. `null` si nadie. */
  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  dicho_por!: RolSolicitante | null;

  @ApiProperty()
  con_comprobante!: boolean;

  @ApiProperty({ type: () => [FacturaServicioDto] })
  facturas!: FacturaServicioDto[];
}

export class AlDiaDto {
  @ApiProperty()
  contrato_id!: string;

  @ApiProperty({ example: '2026-12' })
  mes!: string;

  @ApiProperty({ type: () => ArriendoAlDiaDto })
  arriendo!: ArriendoAlDiaDto;

  /** Solo los servicios que tienen dicho quién los paga ese mes. */
  @ApiProperty({ type: () => [ServicioAlDiaDto] })
  servicios!: ServicioAlDiaDto[];
}
