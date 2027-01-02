import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  EstadoArriendoPropio,
  EstadoInvitacionArriendo,
  MedioPago,
} from '@prisma/client';
import { MedioEscrito } from '../../common/medio-escrito';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { NoEsFechaFutura } from '../../common/validadores-fecha';
import { TextoOpcional } from '../../pago/dto/texto-corto';

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const MENSAJE_MES = { message: 'Escribe el mes como AAAA-MM.' };
const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const ESTADOS_MES_PROPIO = ['ANOTADO', 'SIN_ANOTAR'] as const;
/** Nunca «debe»: que no haya nada anotado no dice que no se pagó. */
export type EstadoMesPropio = (typeof ESTADOS_MES_PROPIO)[number];

export const RESPUESTAS_DESDE_ENLACE = ['MARCADO', 'SIN_MARCAR'] as const;
export type RespuestaDesdeEnlace = (typeof RESPUESTAS_DESDE_ENLACE)[number];

// ---- Lo que se envía ----

export class CrearMiArriendoDto {
  @ApiProperty({
    maxLength: 80,
    example: 'Mi apartamento',
    description: 'Cómo le dice al lugar. Quien abra la invitación lo ve.',
  })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  lugar!: string;

  @TextoOpcional(
    80,
    'Cómo le dice a quien le arrienda. Solo lo ve quien lo escribe.',
  )
  nombre_arrendador?: string;

  @ApiProperty({ example: 90000000, description: 'En centavos.' })
  @IsInt()
  @IsPositive()
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  valor_centavos!: number;

  @ApiProperty({ minimum: 1, maximum: 31 })
  @IsInt()
  @Min(1)
  @Max(31)
  dia_pago!: number;

  /** Desde qué mes anota. No puede ser futuro. */
  @ApiProperty({ type: String, example: '2026-01' })
  @Matches(MES, MENSAJE_MES)
  desde!: string;
}

/** Solo lo que cambia. `nombre_arrendador` en blanco lo quita. */
export class EditarMiArriendoDto extends PartialType(
  OmitType(CrearMiArriendoDto, ['nombre_arrendador'] as const),
) {
  @ApiPropertyOptional({ type: String, maxLength: 80 })
  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nombre_arrendador?: string;
}

export class AnotarPagoPropioDto {
  @ApiProperty({ type: String, example: '2026-12' })
  @Matches(MES, MENSAJE_MES)
  mes!: string;

  @ApiProperty({ example: 90000000, description: 'En centavos.' })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  valor_centavos!: number;

  @ApiProperty({ type: String, format: 'date' })
  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  fecha!: Date;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago' })
  @MedioEscrito()
  medio!: MedioPago;

  @TextoOpcional(300, 'Solo la ve quien la escribe.')
  nota?: string;
}

export class AnotarDanoPropioDto {
  @ApiProperty({ maxLength: 1000 })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  que_paso!: string;

  /** Qué día le avisó a quien arrienda. */
  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  avisado_el?: Date | null;

  @TextoOpcional(80, 'Cómo le avisó: por WhatsApp, en persona…')
  avisado_como?: string;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  arreglado_el?: Date | null;
}

/** Lo que no llega queda como estaba. null quita `avisado_el` o `arreglado_el`. */
export class EditarDanoPropioDto extends PartialType(AnotarDanoPropioDto) {}

export class SubirFotoPropiaDto {
  @ApiProperty({ maxLength: 80, example: 'Cocina' })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  espacio!: string;
}

/** La foto de un daño no lleva más datos. */
export class SubirFotoDeDanoDto {}

// ---- Lo que se responde ----

export class FotoPropiaDto {
  @ApiProperty()
  id!: string;

  /** `null` si es de un daño. */
  @ApiProperty({ type: String, nullable: true })
  espacio!: string | null;

  /** Cuándo se subió, no cuándo se tomó. */
  @ApiProperty({ type: String, format: 'date-time' })
  subida_en!: Date;

  /** `null` si el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;
}

export class DanoPropioDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  que_paso!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  avisado_el!: string | null;

  @ApiProperty({ type: String, nullable: true })
  avisado_como!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  arreglado_el!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: () => [FotoPropiaDto] })
  fotos!: FotoPropiaDto[];
}

export class PagoPropioDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, example: '2026-12' })
  mes!: string;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty({ type: String, format: 'date' })
  fecha!: string;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago' })
  medio!: MedioPago;

  @ApiProperty({ type: String, nullable: true })
  nota!: string | null;

  /** Tiene foto. Se pide con `GET .../pagos/:pagoId/foto`. */
  @ApiProperty()
  con_foto!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  anulado_en!: Date | null;

  /**
   * Lo que se respondió desde el enlace: MARCADO, que lo recibió; SIN_MARCAR, que lo vio y no lo marcó. No dice quién
   * respondió, porque no se sabe. `null` si no se ha respondido.
   */
  @ApiProperty({
    enum: RESPUESTAS_DESDE_ENLACE,
    enumName: 'RespuestaDesdeEnlace',
    nullable: true,
  })
  desde_el_enlace!: RespuestaDesdeEnlace | null;

  /** El pago del contrato, si quien arrienda lo aceptó con su cuenta. Es lo único que significa «confirmado». */
  @ApiProperty({ type: String, nullable: true })
  pago_id!: string | null;
}

export class FotoDePagoPropioDto {
  /** `null` si no tiene foto o no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;
}

export class MesPropioDto {
  @ApiProperty({ type: String, example: '2026-12' })
  mes!: string;

  /** SIN_ANOTAR no dice que se deba: solo que no hay nada anotado. */
  @ApiProperty({ enum: ESTADOS_MES_PROPIO, enumName: 'EstadoMesPropio' })
  estado!: EstadoMesPropio;

  @ApiProperty()
  anotado_centavos!: number;
}

export class InvitacionArriendoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    enum: EstadoInvitacionArriendo,
    enumName: 'EstadoInvitacionArriendo',
  })
  estado!: EstadoInvitacionArriendo;

  /** Abierta, pero ya pasaron los 14 días: el enlace no abre. */
  @ApiProperty()
  vencida!: boolean;

  @ApiProperty()
  con_fotos!: boolean;

  @ApiProperty()
  con_danos!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  vence_en!: Date;

  /** Se respondió desde el enlace. No se sabe quién lo abrió. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  respondida_en!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  tomada_en!: Date | null;
}

export class InvitacionCreadaDto extends InvitacionArriendoDto {
  /** La dirección para compartir. Solo se muestra aquí. */
  @ApiProperty()
  url!: string;
}

export class MiArriendoResumenDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  lugar!: string;

  @ApiProperty({ type: String, nullable: true })
  nombre_arrendador!: string | null;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty()
  dia_pago!: number;

  @ApiProperty({ type: String, example: '2026-01' })
  desde!: string;

  @ApiProperty({ enum: EstadoArriendoPropio, enumName: 'EstadoArriendoPropio' })
  estado!: EstadoArriendoPropio;

  /** El contrato al que pasó. */
  @ApiProperty({ type: String, nullable: true })
  contrato_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  terminado_en!: Date | null;

  /** La última. `null` si no ha invitado a nadie. */
  @ApiProperty({ type: () => InvitacionArriendoDto, nullable: true })
  invitacion!: InvitacionArriendoDto | null;
}

export class MiArriendoDto extends MiArriendoResumenDto {
  /** Del más nuevo al más viejo, hasta el mes actual o el mes en que se terminó. */
  @ApiProperty({ type: () => [MesPropioDto] })
  meses!: MesPropioDto[];

  /** Del mes más nuevo al más viejo, con los anulados. */
  @ApiProperty({ type: () => [PagoPropioDto] })
  pagos!: PagoPropioDto[];
}
