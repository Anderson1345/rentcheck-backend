import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ConceptoPago, MedioPago } from '@prisma/client';
import { MedioEscrito } from '../../common/medio-escrito';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { NoEsFechaFutura } from '../../common/validadores-fecha';
import { QueCobro, QueCuota, QueSePaga } from './concepto-de-pago';
import { NombreCorto } from './texto-corto';

/** Cuerpo de `POST /contratos/:id/pagos`: lo que el arrendador anota de un pago que ya recibió. */
export class AnotarPagoDto {
  @ApiProperty({ example: 150000000, minimum: 1, description: 'En centavos.' })
  @IsInt()
  @Min(1)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  monto_centavos!: number;

  /** Día en que se pagó (`AAAA-MM-DD`): no puede ser futuro ni anterior al inicio del contrato. */
  @ApiProperty({ type: String, format: 'date' })
  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  fecha!: Date;

  /** Mes que cubre. Sin él, el no pagado más antiguo. */
  @ApiPropertyOptional({ type: String, format: 'date' })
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

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago' })
  @MedioEscrito()
  medio!: MedioPago;

  @NombreCorto()
  entregado_por?: string;

  @NombreCorto()
  recibido_por?: string;

  /** `true`: es otro pago aunque ya haya uno aprobado del mismo mes y valor. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  confirmar_duplicado?: boolean;
}
