import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AcuerdoVigenteDto } from './dto-acuerdo-vigente';
import { DescuentoDeMesDto, OtroCobroDto } from './dto-otros-cobros';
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

  /** Lo pagado de este mes, con lo que le abonaron las cuotas de un acuerdo. */
  @ApiProperty()
  montoAprobadoCentavos!: number;

  /** Lo que se acordó descontar por un arreglo; 0 si nada. No es un pago ni suma en ingresos. */
  @ApiProperty()
  descuentoCentavos!: number;

  /** Canon menos descuento: con esto recibido, el mes queda PAGADO. */
  @ApiProperty()
  aPagarCentavos!: number;

  /** Lo cubre un acuerdo de pago vigente: se paga en sus cuotas. Pagarlo directo da 409 MES_EN_ACUERDO. */
  @ApiProperty()
  en_acuerdo!: boolean;

  /** Está vencido y cuenta como mora. Uno en un acuerdo no, mientras ninguna cuota esté vencida. */
  @ApiProperty()
  en_mora!: boolean;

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

  /** Partes de arreglos que quien vive ahí aceptó pagar. Las que no ha aceptado no se deben y no salen. */
  @ApiProperty({ type: () => OtroCobroDto, isArray: true })
  otros_cobros!: OtroCobroDto[];

  /** Descuentos acordados de meses que todavía no están en `periodos`. */
  @ApiProperty({ type: () => DescuentoDeMesDto, isArray: true })
  descuentos_por_venir!: DescuentoDeMesDto[];

  /** El acuerdo de pago vigente; null si no hay. */
  @ApiProperty({ type: () => AcuerdoVigenteDto, nullable: true })
  acuerdo_vigente!: AcuerdoVigenteDto | null;

  /** Solo con el contrato ya terminado: lo que no se alcanzó a descontar. RentCheck no lo paga ni lo compensa. */
  @ApiProperty()
  saldo_a_favor_centavos!: number;
}
