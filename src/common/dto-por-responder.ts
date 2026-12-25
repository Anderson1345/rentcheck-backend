import { ApiProperty } from '@nestjs/swagger';
import { SentidoCobroArreglo } from '@prisma/client';

// Lo que espera a una de las partes (BK2 G8), igual para los dos roles. Sin nombres ni textos escritos por personas.

export const QUE_DEL_COBRO = ['PROPUESTA', 'QUITAR_DESCUENTO'] as const;
export const QUE_DEL_ACUERDO = ['PROPUESTA', 'TERMINAR'] as const;

export class CobroPorResponderDto {
  @ApiProperty()
  cobro_id!: string;

  @ApiProperty()
  solicitud_id!: string;

  /** Lo que propuso la otra parte: el cobro mismo, o quitar lo que falta por descontar. */
  @ApiProperty({ enum: QUE_DEL_COBRO, enumName: 'QueDelCobro' })
  que!: (typeof QUE_DEL_COBRO)[number];

  @ApiProperty({ enum: SentidoCobroArreglo, enumName: 'SentidoCobroArreglo' })
  sentido!: SentidoCobroArreglo;

  @ApiProperty()
  valor_centavos!: number;

  /** Desde cuándo espera. */
  @ApiProperty({ type: String, format: 'date-time' })
  desde!: Date;
}

export class AcuerdoPorResponderDto {
  @ApiProperty()
  acuerdo_id!: string;

  /** Lo que propuso la otra parte: un acuerdo, o terminar el que va. */
  @ApiProperty({ enum: QUE_DEL_ACUERDO, enumName: 'QueDelAcuerdo' })
  que!: (typeof QUE_DEL_ACUERDO)[number];

  /** Desde cuándo espera. */
  @ApiProperty({ type: String, format: 'date-time' })
  desde!: Date;
}

export class CuotaVencidaDto {
  @ApiProperty()
  acuerdo_id!: string;

  @ApiProperty()
  cuota_id!: string;

  @ApiProperty()
  numero!: number;

  @ApiProperty()
  falta_centavos!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  vence!: Date;
}
