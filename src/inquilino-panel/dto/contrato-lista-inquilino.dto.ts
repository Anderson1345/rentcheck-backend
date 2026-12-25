import { ApiProperty } from '@nestjs/swagger';
import {
  ConceptoPago,
  EstadoContrato,
  MedioPago,
  TipoDesacuerdo,
  TipoServicio,
  TipoUnidad,
} from '@prisma/client';

// Respuesta de `GET /inquilino/contratos`, lo primero que pide la app al abrir. Los pendientes (BK1-C) traen la
// cantidad de verdad y hasta 5 elementos, primero los más viejos, con los ids para abrirlos.

export class PagoPorResponderDto {
  @ApiProperty()
  pago_id!: string;

  @ApiProperty({ enum: ConceptoPago, enumName: 'ConceptoPago' })
  concepto!: ConceptoPago;

  /** El mes que cubre; null si es un abono al saldo de antes. */
  @ApiProperty({ type: String, nullable: true, example: '2026-12' })
  mes!: string | null;

  @ApiProperty({ example: 120000000 })
  monto_centavos!: number;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago', nullable: true })
  medio!: MedioPago | null;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_reportada!: Date;
}

export class DesacuerdoDelContratoDto {
  @ApiProperty()
  desacuerdo_id!: string;

  /** Null si es sobre el saldo de antes. */
  @ApiProperty({ type: String, nullable: true })
  pago_id!: string | null;

  @ApiProperty({ enum: TipoDesacuerdo, enumName: 'TipoDesacuerdo' })
  tipo!: TipoDesacuerdo;

  @ApiProperty({ type: String, format: 'date-time' })
  abierto_en!: Date;
}

export class PartePorDarDto {
  @ApiProperty()
  parte_id!: string;

  @ApiProperty()
  factura_id!: string;

  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ example: '2026-12' })
  mes!: string;

  /** Su parte menos lo que ya entregó. */
  @ApiProperty({ example: 4500000 })
  falta_centavos!: number;

  /** Hasta cuándo se le puede pagar a la empresa; null si no se anotó. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  vence!: Date | null;
}

export class PagosPorResponderDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [PagoPorResponderDto] })
  elementos!: PagoPorResponderDto[];
}

export class DesacuerdosDelContratoDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [DesacuerdoDelContratoDto] })
  elementos!: DesacuerdoDelContratoDto[];
}

export class PartesPorDarDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [PartePorDarDto] })
  elementos!: PartePorDarDto[];
}

export class PendientesDelInquilinoDto {
  /** Pagos que anotó quien arrienda y a los que falta decir si están bien. */
  @ApiProperty({ type: () => PagosPorResponderDto })
  pagos_anotados_sin_responder!: PagosPorResponderDto;

  @ApiProperty({ type: () => DesacuerdosDelContratoDto })
  desacuerdos_abiertos!: DesacuerdosDelContratoDto;

  /** Partes de un recibo que falta dar. Una en reclamo no está aquí. */
  @ApiProperty({ type: () => PartesPorDarDto })
  partes_por_dar!: PartesPorDarDto;
}

export class UnidadDeListaDto {
  /** Sirve para crear solicitudes de mantenimiento. */
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Apto 402' })
  nombre!: string;

  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad' })
  tipo!: TipoUnidad;
}

export class InmuebleDeListaDto {
  @ApiProperty({ example: 'Calle 45 # 12-30' })
  direccion!: string;

  @ApiProperty({ example: 'Tunja' })
  ciudad!: string;
}

export class ContratoDeListaInquilinoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_inicio!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_fin!: Date;

  @ApiProperty({ type: () => UnidadDeListaDto })
  unidad!: UnidadDeListaDto;

  @ApiProperty({ type: () => InmuebleDeListaDto })
  inmueble!: InmuebleDeListaDto;

  /** Solo con el contrato ACTIVO; si no, null. */
  @ApiProperty({
    type: String,
    enum: ['al_dia', 'en_mora', 'pendiente'],
    nullable: true,
  })
  estado_pago!: string | null;

  @ApiProperty({ type: () => PendientesDelInquilinoDto })
  pendientes!: PendientesDelInquilinoDto;
}
