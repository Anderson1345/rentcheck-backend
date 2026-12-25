import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SaldoAnteriorDto } from './dto-saldo-anterior';
import type { EstadoPeriodo } from './estado-cuenta.util';

// Describe lo que ya responden los dos estados de cuenta (`construirRespuestaEstadoCuenta`) y el saldo de antes.

export class PeriodoEstadoCuentaDto {
  /** Primer día del mes. */
  @ApiProperty({ type: String, format: 'date-time' })
  periodo!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  fechaLimite!: Date;

  @ApiProperty()
  canonVigenteCentavos!: number;

  @ApiProperty({
    enum: ['PAGADO', 'PARCIAL', 'EN_REVISION', 'VENCIDO', 'PENDIENTE'],
  })
  estado!: EstadoPeriodo;

  @ApiProperty()
  montoAprobadoCentavos!: number;

  /** Hay un pago de este mes en desacuerdo. No cambia lo que suma. */
  @ApiProperty()
  desacuerdo_abierto!: boolean;

  /** Solo en la respuesta del inquilino. */
  @ApiPropertyOptional({ example: 'REF-7K3QX-M9R2P' })
  referencia?: string;
}

export class EstadoCuentaDto {
  @ApiProperty({ enum: ['al_dia', 'en_mora', 'pendiente'] })
  estadoPago!: 'al_dia' | 'en_mora' | 'pendiente';

  @ApiProperty({ type: () => PeriodoEstadoCuentaDto, isArray: true })
  periodos!: PeriodoEstadoCuentaDto[];

  /** null si el contrato no tiene saldo de antes. */
  @ApiProperty({ type: () => SaldoAnteriorDto, nullable: true })
  saldo_anterior!: SaldoAnteriorDto | null;
}
