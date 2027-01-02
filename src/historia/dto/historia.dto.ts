import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ActorHecho,
  EstadoActaEntrega,
  EstadoPago,
  EstadoSolicitudMantenimiento,
  MedioHecho,
  MedioPago,
  Momento,
  RolSolicitante,
  TipoDesacuerdo,
  TipoHecho,
  TipoServicio,
  UrgenciaMantenimiento,
} from '@prisma/client';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import {
  ESTADOS_PERIODO,
  type EstadoPeriodo,
} from '../../common/estado-de-pago.util';
import { HechosQueryDto } from '../../hecho/dto/hechos.dto';
import {
  ArriendoAlDiaDto,
  ServicioAlDiaDto,
} from '../../servicio/dto/servicio.dto';
import { PAGOS_A_TIEMPO } from '../entrada';
import { GRUPOS_HISTORIA, type GrupoHistoria } from '../grupos-historia';

export class HistoriaQueryDto extends HechosQueryDto {
  /** Sin él, todo. */
  @ApiPropertyOptional({ enum: GRUPOS_HISTORIA, enumName: 'GrupoHistoria' })
  @IsOptional()
  @IsIn(GRUPOS_HISTORIA)
  grupo?: GrupoHistoria;
}

export class HistoriaPdfQueryDto {
  @ApiPropertyOptional({ enum: GRUPOS_HISTORIA, enumName: 'GrupoHistoria' })
  @IsOptional()
  @IsIn(GRUPOS_HISTORIA)
  grupo?: GrupoHistoria;
}

export class PagosAgrupadosDto {
  @ApiProperty()
  cantidad!: number;

  @ApiProperty({ example: '2026-03' })
  desde!: string;

  @ApiProperty({ example: '2026-11' })
  hasta!: string;

  @ApiProperty()
  total_centavos!: number;
}

const TIPOS_DE_ENTRADA = [...Object.values(TipoHecho), PAGOS_A_TIEMPO];

export class EntradaHistoriaDto {
  @ApiProperty()
  id!: string;

  /** Un tipo de hecho, o PAGOS_A_TIEMPO: varios meses seguidos en una sola entrada. */
  @ApiProperty({ enum: TIPOS_DE_ENTRADA, enumName: 'TipoEntradaHistoria' })
  tipo!: TipoHecho | typeof PAGOS_A_TIEMPO;

  @ApiProperty({ enum: GRUPOS_HISTORIA, enumName: 'GrupoHistoria' })
  grupo!: GrupoHistoria;

  /** Se armó con lo que ya estaba guardado antes de que existiera el registro: no se sabe quién ni a qué hora. */
  @ApiProperty()
  reconstruido!: boolean;

  @ApiProperty({ example: '2026-12-01' })
  dia!: string;

  /** `null` si es reconstruido. */
  @ApiProperty({ type: Date, nullable: true })
  ocurrido_en!: Date | null;

  /** `null` si es reconstruido o son varios pagos. */
  @ApiProperty({ enum: ActorHecho, enumName: 'ActorHecho', nullable: true })
  actor!: ActorHecho | null;

  @ApiProperty({ enum: MedioHecho, enumName: 'MedioHecho', nullable: true })
  medio!: MedioHecho | null;

  /** Qué pasó, en una frase. */
  @ApiProperty()
  texto!: string;

  /** Lo hizo alguien que le ayuda a quien arrienda: la frase para mostrar. null en lo demás y en PAGOS_A_TIEMPO. */
  @ApiProperty({ type: String, nullable: true, example: 'Lo anotó Paola' })
  lo_hizo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  pago_id!: string | null;

  @ApiProperty({ type: String, nullable: true })
  solicitud_id!: string | null;

  /** Como en `GET /contratos/:id/hechos`. */
  @ApiProperty({ type: Object, additionalProperties: true, nullable: true })
  antes!: object | null;

  @ApiProperty({ type: Object, additionalProperties: true, nullable: true })
  despues!: object | null;

  /** Solo en PAGOS_A_TIEMPO. */
  @ApiProperty({ type: () => PagosAgrupadosDto, nullable: true })
  agrupados!: PagosAgrupadosDto | null;
}

export class PaginaHistoriaDto {
  @ApiProperty({ type: () => [EntradaHistoriaDto] })
  items!: EntradaHistoriaDto[];

  /** null si no hay más. */
  @ApiProperty({ type: String, nullable: true })
  siguiente_cursor!: string | null;
}

export class EntradaHistoriaUnidadDto extends EntradaHistoriaDto {
  /** De cuál de sus arriendos es; null si es de la ficha. */
  @ApiProperty({ type: String, nullable: true })
  contrato_id!: string | null;
}

export class PaginaHistoriaUnidadDto {
  @ApiProperty({ type: () => [EntradaHistoriaUnidadDto] })
  items!: EntradaHistoriaUnidadDto[];

  /** null si no hay más. */
  @ApiProperty({ type: String, nullable: true })
  siguiente_cursor!: string | null;
}

// ---- El cierre de un mes ----

export class PagoDelCierreDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  monto_centavos!: number;

  @ApiProperty({ example: '2026-11-04' })
  fecha!: string;

  @ApiProperty({ enum: EstadoPago, enumName: 'EstadoPago' })
  estado!: EstadoPago;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago', nullable: true })
  medio!: MedioPago | null;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  registrado_por!: RolSolicitante;

  @ApiProperty()
  con_comprobante!: boolean;

  /** Número del recibo vigente. */
  @ApiProperty({ type: Number, nullable: true })
  recibo!: number | null;

  /** Se pagó en línea de prueba: no entró plata de verdad. */
  @ApiProperty()
  es_de_prueba!: boolean;
}

export class ArregloDelCierreDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    enum: UrgenciaMantenimiento,
    enumName: 'UrgenciaMantenimiento',
  })
  urgencia!: UrgenciaMantenimiento;

  @ApiProperty({ example: '2026-11-04' })
  pedido!: string;

  /** Cómo quedó al terminar el mes. */
  @ApiProperty({
    enum: EstadoSolicitudMantenimiento,
    enumName: 'EstadoSolicitudMantenimiento',
  })
  estado!: EstadoSolicitudMantenimiento;
}

export const TIPOS_DESACUERDO_CIERRE = [
  ...Object.values(TipoDesacuerdo),
  'PARTE_DE_SERVICIO',
] as const;

export class DesacuerdoDelCierreDto {
  @ApiProperty()
  id!: string;

  /** PARTE_DE_SERVICIO: un reclamo por la parte de un recibo. */
  @ApiProperty({
    enum: TIPOS_DESACUERDO_CIERRE,
    enumName: 'TipoDesacuerdoCierre',
  })
  tipo!: (typeof TIPOS_DESACUERDO_CIERRE)[number];

  @ApiProperty({ type: String, nullable: true })
  pago_id!: string | null;

  @ApiProperty({
    enum: TipoServicio,
    enumName: 'TipoServicio',
    nullable: true,
  })
  servicio!: TipoServicio | null;

  @ApiProperty()
  abierto!: boolean;
}

export class DescuentoDelCierreDto {
  @ApiProperty()
  cobro_id!: string;

  /** El arreglo que se descuenta. */
  @ApiProperty()
  solicitud_id!: string;

  @ApiProperty()
  valor_centavos!: number;
}

export class CobroDelCierreDto {
  @ApiProperty()
  cobro_id!: string;

  @ApiProperty()
  solicitud_id!: string;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty()
  pagado_centavos!: number;

  /** De lo pagado, cuánto se pagó en línea de prueba: no entró plata de verdad. */
  @ApiProperty()
  pagado_de_prueba_centavos!: number;
}

export class CuotaDelCierreDto {
  @ApiProperty()
  acuerdo_id!: string;

  @ApiProperty()
  cuota_id!: string;

  @ApiProperty()
  numero!: number;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty()
  pagado_centavos!: number;

  /** De lo pagado, cuánto se pagó en línea de prueba: no entró plata de verdad. */
  @ApiProperty()
  pagado_de_prueba_centavos!: number;

  @ApiProperty({ example: '2026-11-15' })
  vence!: string;

  @ApiProperty({ enum: ESTADOS_PERIODO, enumName: 'EstadoPeriodoPago' })
  estado!: EstadoPeriodo;
}

export class EntregaDelCierreDto {
  @ApiProperty()
  acta_id!: string;

  @ApiProperty({ enum: Momento, enumName: 'Momento' })
  momento!: Momento;

  @ApiProperty()
  version!: number;

  @ApiProperty({ enum: EstadoActaEntrega, enumName: 'EstadoActaEntrega' })
  estado!: EstadoActaEntrega;

  @ApiProperty({ example: '2026-11-15' })
  enviada!: string;

  @ApiProperty({ type: String, nullable: true, example: '2026-11-16' })
  respondida!: string | null;
}

/** Lo que un mes puede tener desde BK2. Vacío si no hubo nada. */
export class LoNuevoDelCierreDto {
  /** Lo que se descontó del canon de ese mes por un arreglo. */
  @ApiProperty({ type: () => [DescuentoDelCierreDto] })
  descuentos!: DescuentoDelCierreDto[];

  /** Lo que el inquilino aceptó pagar de un arreglo ese mes. */
  @ApiProperty({ type: () => [CobroDelCierreDto] })
  cobros!: CobroDelCierreDto[];

  /** Las cuotas de un acuerdo que vencían ese mes. */
  @ApiProperty({ type: () => [CuotaDelCierreDto] })
  cuotas!: CuotaDelCierreDto[];

  /** Las entregas o devoluciones que se enviaron ese mes. */
  @ApiProperty({ type: () => [EntregaDelCierreDto] })
  entregas!: EntregaDelCierreDto[];
}

export const ESTADOS_CONFORME = ['SIN_RESPONDER', 'VIGENTE', 'CAMBIO'] as const;

export class ConformeDto {
  /** CAMBIO: algo del mes cambió después de que lo aceptó. */
  @ApiProperty({ enum: ESTADOS_CONFORME, enumName: 'EstadoConforme' })
  estado!: (typeof ESTADOS_CONFORME)[number];

  @ApiProperty({ type: Date, nullable: true })
  aceptado_en!: Date | null;
}

export class ConformesDto {
  @ApiProperty({ type: () => ConformeDto })
  arrendador!: ConformeDto;

  @ApiProperty({ type: () => ConformeDto })
  inquilino!: ConformeDto;
}

export class CierreMesDto extends LoNuevoDelCierreDto {
  @ApiProperty()
  contrato_id!: string;

  @ApiProperty({ example: '2026-11' })
  mes!: string;

  @ApiProperty({ type: () => ArriendoAlDiaDto })
  arriendo!: ArriendoAlDiaDto;

  @ApiProperty({ type: () => [PagoDelCierreDto] })
  pagos!: PagoDelCierreDto[];

  /** Con lo que le tocó de cada recibo repartido. */
  @ApiProperty({ type: () => [ServicioAlDiaDto] })
  servicios!: ServicioAlDiaDto[];

  /** Los que se pidieron ese mes. */
  @ApiProperty({ type: () => [ArregloDelCierreDto] })
  arreglos!: ArregloDelCierreDto[];

  /** Sobre los pagos y los recibos de ese mes. */
  @ApiProperty({ type: () => [DesacuerdoDelCierreDto] })
  desacuerdos!: DesacuerdoDelCierreDto[];

  /** Se manda tal cual al aceptar. */
  @ApiProperty()
  huella!: string;

  @ApiProperty({ type: () => ConformesDto })
  conformes!: ConformesDto;

  /** «Cambió después de que lo aceptaron.», o `null`. */
  @ApiProperty({ type: String, nullable: true })
  aviso!: string | null;

  /** Algo de lo que aquí sale como pagado se pagó en línea de prueba. El PDF lo dice en grande. */
  @ApiProperty()
  con_pagos_de_prueba!: boolean;
}

export class AceptarCierreDto {
  /** La del resumen que se vio. */
  @ApiProperty()
  @IsString()
  @Matches(/^[0-9a-f]{64}$/, { message: 'La huella no es válida.' })
  huella!: string;
}
