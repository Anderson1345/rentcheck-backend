import { ApiProperty } from '@nestjs/swagger';

/** La parte de un arreglo que quien vive ahí aceptó pagar, en centavos. No es un mes ni pone el contrato en mora. */
export class OtroCobroDto {
  /** Se manda en `cobro_arreglo_id` al pagarlo, con `concepto: ARREGLO`. */
  @ApiProperty()
  cobro_arreglo_id!: string;

  /** De qué arreglo es. */
  @ApiProperty()
  solicitud_id!: string;

  @ApiProperty({ type: String, nullable: true })
  titulo!: string | null;

  @ApiProperty()
  total!: number;

  /** Los pagos aprobados y lo que abonaron las cuotas de un acuerdo. */
  @ApiProperty()
  pagado!: number;

  /** Casi siempre 0: solo si después de perdonar lo que faltaba se anuló un pago. total = pagado + perdonado + pendiente. */
  @ApiProperty()
  perdonado!: number;

  @ApiProperty()
  pendiente!: number;

  /** Cuándo se aceptó. */
  @ApiProperty({ type: String, format: 'date-time' })
  desde!: Date;
}

/** Lo que se acordó descontar del arriendo de un mes. */
export class DescuentoDeMesDto {
  /** Primer día del mes. */
  @ApiProperty({ type: String, format: 'date-time' })
  periodo!: Date;

  @ApiProperty()
  valor_centavos!: number;
}
