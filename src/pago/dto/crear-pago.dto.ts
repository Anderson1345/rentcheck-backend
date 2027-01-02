import { Type } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { ConceptoPago, MedioPago } from '@prisma/client';
import { MedioEscrito } from '../../common/medio-escrito';
import { QueCobro, QueCuota, QueSePaga } from './concepto-de-pago';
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

  @QueSePaga()
  concepto?: ConceptoPago;

  @QueCobro()
  cobro_arreglo_id?: string;

  @QueCuota()
  cuota_id?: string;

  /** Cómo se pagó. Con EFECTIVO el comprobante es opcional. */
  @IsOptional()
  @MedioEscrito()
  medio?: MedioPago;

  @NombreCorto()
  entregado_por?: string;

  @NombreCorto()
  recibido_por?: string;
}
