import { ApiProperty } from '@nestjs/swagger';
import { ESTADOS_PERIODO, type EstadoPeriodo } from './estado-de-pago.util';

export class CuotaDto {
  @ApiProperty()
  numero!: number;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  vence!: Date;
}

export class CuotaConEstadoDto extends CuotaDto {
  /** Se manda en `cuota_id` al pagarla, con `concepto: CUOTA_ACUERDO`. */
  @ApiProperty()
  id!: string;

  @ApiProperty()
  pagado_centavos!: number;

  @ApiProperty()
  pendiente_centavos!: number;

  /** Como un mes: VENCIDO y PARCIAL ya pasaron su fecha. */
  @ApiProperty({ enum: ESTADOS_PERIODO })
  estado!: EstadoPeriodo;
}

/** El acuerdo de pago vigente, en el estado de cuenta: lo que cubre se paga en sus cuotas y no directo. */
export class AcuerdoVigenteDto {
  @ApiProperty()
  id!: string;

  /** Lo que falta de todas las cuotas. */
  @ApiProperty()
  pendiente_centavos!: number;

  @ApiProperty({ type: () => [CuotaConEstadoDto] })
  cuotas!: CuotaConEstadoDto[];

  /** La primera sin completar: no se puede pagar otra antes. */
  @ApiProperty({ type: String, nullable: true })
  cuota_que_toca!: string | null;

  /** Con una vencida, los meses cubiertos vuelven a contar como mora. */
  @ApiProperty()
  con_cuota_vencida!: boolean;

  @ApiProperty()
  cubre_saldo_anterior!: boolean;

  /** Los cobros de arreglos que cubre. */
  @ApiProperty({ type: [String] })
  cobros_arreglo!: string[];
}
