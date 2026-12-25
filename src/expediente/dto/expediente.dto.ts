import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RolSolicitante, TipoSoporte } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDate,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import type { ComprobanteTipo } from '../../common/comprobante-tipo.util';
import { NoEsFechaFutura } from '../../common/validadores-fecha';
import { SECCIONES_EXPEDIENTE, type SeccionExpediente } from '../secciones';

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const MENSAJE_MES = { message: 'Escribe el mes como AAAA-MM.' };
const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// ---- Avisos de cobro ----

export const MEDIOS_AVISO_COBRO = ['WHATSAPP', 'LLAMADA'] as const;
export type MedioAvisoCobro = (typeof MEDIOS_AVISO_COBRO)[number];

export class AnotarAvisoCobroDto {
  @ApiProperty({ enum: MEDIOS_AVISO_COBRO, enumName: 'MedioAvisoCobro' })
  @IsIn(MEDIOS_AVISO_COBRO)
  medio!: MedioAvisoCobro;

  @ApiPropertyOptional({
    type: String,
    example: '2026-12',
    description: 'Opcional: el mes que se cobra, AAAA-MM.',
  })
  @IsOptional()
  @Matches(MES, MENSAJE_MES)
  mes?: string;
}

export class UltimoAvisoCobroDto {
  @ApiProperty({ enum: MEDIOS_AVISO_COBRO, enumName: 'MedioAvisoCobro' })
  medio!: MedioAvisoCobro;

  /** Cuándo se abrió la última vez. `null` si nunca. No dice si se envió. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  ultimo_en!: Date | null;

  /** Si ya se abrió hoy, en Bogotá. */
  @ApiProperty()
  hoy!: boolean;
}

export class AvisosCobroDto {
  /** Siempre los dos medios, en el mismo orden. */
  @ApiProperty({ type: () => [UltimoAvisoCobroDto] })
  ultimos!: UltimoAvisoCobroDto[];
}

// ---- Soportes ----

export const MAXIMO_TITULO_SOPORTE = 80;
export const MAXIMO_MOTIVO_RETIRO = 200;

export class GuardarSoporteDto {
  @ApiProperty({ enum: TipoSoporte, enumName: 'TipoSoporte' })
  @IsEnum(TipoSoporte)
  tipo!: TipoSoporte;

  @ApiProperty({ maxLength: MAXIMO_TITULO_SOPORTE })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_TITULO_SOPORTE)
  titulo!: string;

  @ApiProperty({
    type: String,
    format: 'date',
    description: 'La fecha que dice el documento. No puede ser futura.',
  })
  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  fecha_documento!: Date;
}

export class RetirarSoporteDto {
  @ApiProperty({ maxLength: MAXIMO_MOTIVO_RETIRO })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_MOTIVO_RETIRO)
  motivo!: string;
}

export class SoporteDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: TipoSoporte, enumName: 'TipoSoporte' })
  tipo!: TipoSoporte;

  @ApiProperty()
  titulo!: string;

  @ApiProperty({ type: String, format: 'date', example: '2026-12-01' })
  fecha_documento!: string;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  subido_por!: RolSolicitante;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  /** SHA-256 del archivo tal como se subió. */
  @ApiProperty()
  huella!: string;

  /** `null` si no está disponible, o si se retiró y lo subió la otra parte. */
  @ApiProperty({ type: String, nullable: true })
  archivo_url!: string | null;

  @ApiProperty({
    enum: ['IMAGEN', 'PDF'],
    enumName: 'ComprobanteTipo',
    nullable: true,
  })
  archivo_tipo!: ComprobanteTipo | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  retirado_en!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  motivo_retiro!: string | null;
}

export class SoportesDto {
  /** Del más nuevo al más viejo, con los retirados. */
  @ApiProperty({ type: () => [SoporteDto] })
  soportes!: SoporteDto[];

  @ApiProperty({ description: 'Cuántos se pueden guardar sin retirar.' })
  maximo!: number;
}

// ---- Expediente ----

export class ExpedienteQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: 'PAGOS,ARREGLOS',
    description: `Separadas por comas. Sin ella van todas: ${SECCIONES_EXPEDIENTE.join(', ')}.`,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').map((s) => s.trim()) : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(SECCIONES_EXPEDIENTE.length)
  @ArrayUnique()
  @IsIn(SECCIONES_EXPEDIENTE, { each: true })
  secciones?: SeccionExpediente[];

  @ApiPropertyOptional({
    type: String,
    example: '2026-01',
    description: 'Desde el primer día de este mes, AAAA-MM.',
  })
  @IsOptional()
  @Matches(MES, MENSAJE_MES)
  desde?: string;

  @ApiPropertyOptional({
    type: String,
    example: '2026-12',
    description: 'Hasta el último día de este mes, AAAA-MM.',
  })
  @IsOptional()
  @Matches(MES, MENSAJE_MES)
  hasta?: string;
}

export class SeccionVistaPreviaDto {
  @ApiProperty({
    enum: SECCIONES_EXPEDIENTE,
    enumName: 'SeccionExpediente',
  })
  seccion!: SeccionExpediente;

  @ApiProperty()
  titulo!: string;

  /** 0: la sección sale y dice que no hay nada guardado. */
  @ApiProperty()
  cantidad!: number;

  /** Las que van dentro del PDF. */
  @ApiProperty()
  fotos!: number;

  /** Los originales que van en el ZIP, con las fotos. */
  @ApiProperty()
  archivos!: number;
}

export class VistaPreviaExpedienteDto {
  @ApiProperty({ type: () => [SeccionVistaPreviaDto] })
  secciones!: SeccionVistaPreviaDto[];

  @ApiProperty({ description: 'Aproximadas.' })
  paginas!: number;

  @ApiProperty({
    description:
      'Cuántos se pueden pedir todavía en esta hora, entre PDF y ZIP.',
  })
  quedan_por_pedir!: number;
}
