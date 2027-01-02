import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ConceptoPago,
  EstadoIntentoPago,
  MotivoPorAclarar,
} from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDate, IsOptional } from 'class-validator';
import { QueCobro, QueCuota, QueSePaga } from '../pago/dto/concepto-de-pago';

/** Qué se va a pagar. El valor lo pone el servidor: cualquier otro campo no se tiene en cuenta. */
export class EmpezarPagoEnLineaDto {
  @QueSePaga()
  concepto?: ConceptoPago;

  /** Con CANON: qué mes. Sin él, el no pagado más antiguo. */
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  periodo?: Date;

  @QueCobro()
  cobro_arreglo_id?: string;

  @QueCuota()
  cuota_id?: string;
}

/** Se aprobó o se devolvió, y no se pudo aplicar a la cuenta. Lo ven las dos partes. */
export class PorAclararDto {
  @ApiProperty({ type: String, format: 'date-time' })
  en!: Date;

  @ApiProperty({ enum: MotivoPorAclarar, enumName: 'MotivoPorAclarar' })
  motivo!: MotivoPorAclarar;

  /** Para mostrar tal cual. */
  @ApiProperty()
  mensaje!: string;
}

/** Lo que ven las dos partes de un pago en línea de prueba. */
class LoQueVenLosDosDto {
  @ApiProperty({ enum: ConceptoPago, enumName: 'ConceptoPago' })
  concepto!: ConceptoPago;

  /** Solo con CANON: primer día del mes. */
  @ApiProperty({ type: String, format: 'date', nullable: true })
  periodo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  cobro_arreglo_id!: string | null;

  @ApiProperty({ type: String, nullable: true })
  cuota_id!: string | null;

  @ApiProperty({ description: 'En centavos.' })
  valor_centavos!: number;

  /** Siempre `true`: no entra plata de verdad. Dilo donde lo muestres. */
  @ApiProperty({ type: Boolean, example: true })
  de_prueba!: true;

  /** El pago que quedó en la cuenta; null si no quedó ninguno. */
  @ApiProperty({ type: String, nullable: true })
  pago_id!: string | null;

  /** Cuándo lo devolvió la pasarela de prueba. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  devuelto_en!: Date | null;
}

export class PagoEnLineaDto extends LoQueVenLosDosDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  contrato_id!: string;

  /** APROBADO con `pago_id` null es «por aclarar». VENCIDO con `cancelado`: lo canceló quien lo empezó. */
  @ApiProperty({ enum: EstadoIntentoPago, enumName: 'EstadoIntentoPago' })
  estado!: EstadoIntentoPago;

  @ApiProperty()
  cancelado!: boolean;

  /** Se puede cancelar mientras no haya empezado. */
  @ApiProperty()
  se_puede_cancelar!: boolean;

  /**
   * La página para pagar, para abrir en el navegador. Sale al empezar el pago. Después puede venir null: la de la página de
   * prueba se entrega una sola vez.
   */
  @ApiProperty({ type: String, nullable: true })
  direccion_para_pagar!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  vence_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resuelto_en!: Date | null;

  @ApiProperty({ type: () => PorAclararDto, nullable: true })
  por_aclarar!: PorAclararDto | null;
}

export class PagosEnLineaDelContratoDto {
  /** Aquí se puede pagar en línea: el servidor lo tiene encendido y quien arrienda también. */
  @ApiProperty()
  disponible!: boolean;

  @ApiProperty({ type: Boolean, example: true })
  de_prueba!: true;

  /** Para mostrar antes de pagar. */
  @ApiProperty()
  explicacion!: string;

  /** De lo más nuevo a lo más viejo: los últimos 50. */
  @ApiProperty({ type: () => [PagoEnLineaDto] })
  pagos!: PagoEnLineaDto[];
}

/** Lo que ve quien arrienda: sin el id, la referencia, el código ni la transacción. */
export class PagoEnLineaPorAclararDto extends LoQueVenLosDosDto {
  @ApiProperty({ type: () => PorAclararDto })
  por_aclarar!: PorAclararDto;
}
