import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlcancePazYSalvo } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { CONCEPTOS_PAZ_Y_SALVO, type ConceptoPazYSalvo } from './grupos.util';

const esCompleto = (dto: EmitirPazYSalvoDto) =>
  dto.alcance === AlcancePazYSalvo.COMPLETO;

export class EmitirPazYSalvoDto {
  /** Sin él, el de cánones de siempre. */
  @ApiPropertyOptional({ enum: AlcancePazYSalvo, enumName: 'AlcancePazYSalvo' })
  @ValidateIf((dto: EmitirPazYSalvoDto) => dto.alcance !== undefined)
  @IsEnum(AlcancePazYSalvo)
  alcance?: AlcancePazYSalvo;

  /** Obligatorio en COMPLETO. Queda en el documento tal como se escribe. */
  @ApiPropertyOptional({ minLength: 3, maxLength: 1000 })
  @ValidateIf(esCompleto)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Escribe cómo recibiste el lugar.' })
  @MinLength(3, { message: 'Escribe cómo recibiste el lugar.' })
  @MaxLength(1000)
  estado_del_lugar?: string;

  /** Obligatorio en COMPLETO. */
  @ApiPropertyOptional()
  @ValidateIf(esCompleto)
  @IsBoolean({ message: 'Di si te devolvieron las llaves.' })
  llaves_devueltas?: boolean;

  /** Cuántos juegos devolvieron. Solo cuenta en COMPLETO. */
  @ApiPropertyOptional({ minimum: 1, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  juegos_de_llaves?: number;
}

export class RenglonPazYSalvoDto {
  @ApiProperty({ enum: CONCEPTOS_PAZ_Y_SALVO, enumName: 'ConceptoPazYSalvo' })
  concepto!: ConceptoPazYSalvo;

  @ApiProperty({ type: [String], example: ['2026-10', '2026-11'] })
  meses!: string[];

  @ApiProperty({ example: 'Luz: de octubre de 2026 a noviembre de 2026.' })
  texto!: string;
}

export class DiceElArrendadorDto {
  @ApiProperty()
  estado_del_lugar!: string;

  @ApiProperty()
  llaves_devueltas!: boolean;

  /** No viene si no lo dijo. */
  @ApiPropertyOptional()
  juegos_de_llaves?: number;
}

export class GruposPazYSalvoDto {
  /** Con respaldo en RentCheck. */
  @ApiProperty({ type: () => [RenglonPazYSalvoDto] })
  con_respaldo!: RenglonPazYSalvoDto[];

  /** Lo dice el arrendador; RentCheck no lo comprueba. `null` en la vista previa. */
  @ApiProperty({ type: () => DiceElArrendadorDto, nullable: true })
  dice_arrendador!: DiceElArrendadorDto | null;

  /** Sin comprobar. */
  @ApiProperty({ type: () => [RenglonPazYSalvoDto] })
  sin_comprobar!: RenglonPazYSalvoDto[];
}

export const MOTIVOS_NO_PROCEDE = [
  'ESTADO_CONTRATO',
  'DEUDA_VENCIDA',
  'PAGO_EN_REVISION',
  'DESACUERDO_ABIERTO',
  'SALDO_ANTERIOR_PENDIENTE',
  'ACUERDO_VIGENTE',
  'OTROS_COBROS_PENDIENTES',
  'PARTES_SIN_DAR',
] as const;
export type MotivoNoProcede = (typeof MOTIVOS_NO_PROCEDE)[number];

export class VistaPreviaPazYSalvoDto {
  @ApiProperty()
  procede!: boolean;

  @ApiProperty({
    enum: MOTIVOS_NO_PROCEDE,
    enumName: 'MotivoPazYSalvoNoProcede',
    nullable: true,
  })
  motivo!: MotivoNoProcede | null;

  @ApiProperty({ type: String, nullable: true })
  mensaje!: string | null;

  @ApiProperty({ type: () => GruposPazYSalvoDto })
  grupos!: GruposPazYSalvoDto;

  /** Los de la última devolución que se envió, para no volver a escribirlos; null si no hay. */
  @ApiProperty({ type: Number, nullable: true })
  juegos_de_llaves_propuestos!: number | null;
}
