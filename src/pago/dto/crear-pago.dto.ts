import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ConceptoPago, MedioPago } from '@prisma/client';
import { NombreCorto } from './texto-corto';
import { NoEsFechaFutura } from '../../common/validadores-fecha';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';

export class CrearPagoDto {
  @IsString()
  @IsNotEmpty()
  contratoId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsPositive()
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  monto_centavos!: number;

  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  fecha_reportada!: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  periodo?: Date;

  /** SALDO_ANTERIOR: abona al saldo de antes y `periodo` no se tiene en cuenta. Sin él, CANON. */
  @ApiPropertyOptional({ enum: ConceptoPago, enumName: 'ConceptoPago' })
  @IsOptional()
  @IsEnum(ConceptoPago)
  concepto?: ConceptoPago;

  /** Cómo se pagó. Con EFECTIVO el comprobante es opcional. */
  @IsOptional()
  @IsEnum(MedioPago)
  medio?: MedioPago;

  @NombreCorto()
  entregado_por?: string;

  @NombreCorto()
  recibido_por?: string;
}
