import { ApiProperty } from '@nestjs/swagger';
import { EstadoContrato } from '@prisma/client';

// Describe lo que ya responde `GET /inquilino/contratos/:id/panel` (`InquilinoPanelService.obtenerPanel`): no cambia nada.

const ESTADOS = [
  'PAGADO',
  'PARCIAL',
  'EN_REVISION',
  'VENCIDO',
  'PENDIENTE',
] as const;

export class PeriodoDelPanelDto {
  /** Primer día del mes. */
  @ApiProperty({ type: String, format: 'date-time' })
  periodo!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_limite!: Date;

  /** Lo que hay que pagar ese mes, ya con los descuentos acordados. */
  @ApiProperty()
  monto_centavos!: number;

  @ApiProperty({ enum: ESTADOS })
  estado!: (typeof ESTADOS)[number];

  @ApiProperty({ example: 'REF-7K3QX-M9R2P' })
  referencia!: string;
}

export class DeudaDelPanelDto {
  @ApiProperty()
  cantidad!: number;

  @ApiProperty()
  total_pendiente_centavos!: number;

  @ApiProperty({ type: () => [PeriodoDelPanelDto] })
  periodos!: PeriodoDelPanelDto[];
}

export class PuntualidadDelPanelDto {
  @ApiProperty()
  a_tiempo!: number;

  @ApiProperty()
  total!: number;

  /** Los que se pagaron, del todo o en parte, con pagos en línea de prueba: no suman en los otros dos. Dilo si no es cero. */
  @ApiProperty({ example: 0 })
  de_prueba!: number;
}

/** El arriendo está en curso. */
export class PanelEnCursoDto {
  @ApiProperty({ format: 'uuid' })
  contrato_id!: string;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_fin!: Date;

  @ApiProperty()
  dias_restantes!: number;

  @ApiProperty()
  canon_vigente_centavos!: number;

  @ApiProperty({ enum: ['al_dia', 'en_mora', 'pendiente'] })
  estado_pago!: 'al_dia' | 'en_mora' | 'pendiente';

  /** El primero sin pagar; null si no hay. */
  @ApiProperty({ type: () => PeriodoDelPanelDto, nullable: true })
  proximo_periodo!: PeriodoDelPanelDto | null;

  @ApiProperty({ type: () => DeudaDelPanelDto })
  periodos_vencidos!: DeudaDelPanelDto;

  @ApiProperty({ type: () => PuntualidadDelPanelDto })
  puntualidad!: PuntualidadDelPanelDto;
}

/** Todavía no empieza. */
export class PanelPorEmpezarDto {
  @ApiProperty({ enum: [false] })
  contratoFinalizado!: false;

  @ApiProperty({ enum: [true] })
  programado!: true;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_inicio!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_fin!: Date;
}

/** Ya terminó: lo que quedó debiendo. */
export class PanelTerminadoDto {
  @ApiProperty({ enum: [true] })
  contratoFinalizado!: true;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty({ type: () => DeudaDelPanelDto })
  periodos_vencidos!: DeudaDelPanelDto;

  @ApiProperty({ type: () => PuntualidadDelPanelDto })
  puntualidad!: PuntualidadDelPanelDto;
}
