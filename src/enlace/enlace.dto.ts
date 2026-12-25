import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ConceptoPago, PropositoEnlace, RespuestaEnlace } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';

/** Se calcula al leer. Un enlace RESPONDIDO se puede abrir hasta que vence, pero no volver a responder. */
export enum EstadoEnlace {
  VIGENTE = 'VIGENTE',
  RESPONDIDO = 'RESPONDIDO',
  VENCIDO = 'VENCIDO',
  ANULADO = 'ANULADO',
}

export class CrearEnlaceDto {
  /** VER_RECIBO: solo lo muestra. RESPONDER_PAGO: además pregunta si el pago que anotó el arrendador está bien. */
  @ApiProperty({ enum: PropositoEnlace, enumName: 'PropositoEnlace' })
  @IsEnum(PropositoEnlace)
  proposito!: PropositoEnlace;
}

export class FiltroEnlacesDto {
  @ApiPropertyOptional({ enum: EstadoEnlace, enumName: 'EstadoEnlace' })
  @IsOptional()
  @IsEnum(EstadoEnlace)
  estado?: EstadoEnlace;
}

export class ContratoDeEnlaceDto {
  @ApiProperty()
  id!: string;

  /** El nombre como quedó en el contrato. */
  @ApiProperty()
  inquilino_nombre!: string;

  @ApiProperty()
  unidad_nombre!: string;
}

export class PagoDeEnlaceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  monto_centavos!: number;

  /** Primer día del mes que cubre. */
  @ApiProperty({ type: String, format: 'date-time' })
  periodo!: Date;

  @ApiProperty({ enum: ConceptoPago, enumName: 'ConceptoPago' })
  concepto!: ConceptoPago;
}

/** Sin la dirección: solo se ve al crearlo. */
export class EnlaceDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: PropositoEnlace, enumName: 'PropositoEnlace' })
  proposito!: PropositoEnlace;

  @ApiProperty({ enum: EstadoEnlace, enumName: 'EstadoEnlace' })
  estado!: EstadoEnlace;

  @ApiProperty({ type: () => ContratoDeEnlaceDto })
  contrato!: ContratoDeEnlaceDto;

  @ApiProperty({ type: () => PagoDeEnlaceDto, nullable: true })
  pago!: PagoDeEnlaceDto | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  vence_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  anulado_en!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  respondido_en!: Date | null;

  /** Lo que se respondió desde este enlace. No es una respuesta desde la cuenta del inquilino. */
  @ApiProperty({
    enum: RespuestaEnlace,
    enumName: 'RespuestaEnlace',
    nullable: true,
  })
  respuesta!: RespuestaEnlace | null;
}

export class EnlaceCreadoDto extends EnlaceDto {
  /**
   * La dirección completa para enviar. No se guarda ni se puede volver a pedir: al repetir la petición con la misma
   * `Idempotency-Key` llega `null`, y lo que queda es anular el enlace y crear otro.
   */
  @ApiProperty({ type: String, nullable: true, example: 'https://…/e/…' })
  url!: string | null;
}
