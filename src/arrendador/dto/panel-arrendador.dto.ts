import { ApiProperty } from '@nestjs/swagger';
import { ESTADOS_OCUPACION_UNIDAD } from '../../common/panel-arrendador.util';
import type { EstadoOcupacionUnidad } from '../../common/panel-arrendador.util';
import {
  AcuerdosDelPanelDto,
  CobrosDelPanelDto,
  CuotasDelPanelDto,
  DesacuerdosDelPanelDto,
  PartesDelPanelDto,
  ReclamosDelPanelDto,
  ServiciosDelPanelDto,
} from './pendientes-panel.dto';

// Respuesta de GET /arrendadores/panel (B-58). Las clases solo DESCRIBEN lo que construye la función
// pura src/common/panel-arrendador.util.ts: no cambian nada. Los decoradores van explícitos para que
// el esquema salga igual con o sin el plugin de Swagger. Dinero en centavos enteros; fechas de día
// como "AAAA-MM-DD" y meses como "AAAA-MM", siempre en la zona horaria de Bogotá.

export class RecaudoPanelDto {
  /** Suma del canon de los períodos cuya fecha límite cae en el mes (cada uno con el canon que regía entonces). */
  @ApiProperty({ example: 4000000 })
  esperado_centavos!: number;

  /** Lo aprobado de esos períodos, sin pasar del canon de cada uno. */
  @ApiProperty({ example: 3400000 })
  aprobado_centavos!: number;

  /** Lo que está pendiente de aprobación en períodos EN_REVISION, sin pasar del saldo del período. */
  @ApiProperty({ example: 600000 })
  en_revision_centavos!: number;

  /** Lo que falta: esperado − aprobado − en revisión (incluye lo que aún no vence). */
  @ApiProperty({ example: 0 })
  sin_reportar_centavos!: number;

  /** Contratos con al menos un período en el mes. */
  @ApiProperty({ example: 4 })
  contratos!: number;
}

// ---- B0.7-B (B-82, D-14): quién me debe, cómo va el año, por inmueble y ocupación por unidad ----

export class UnidadMorosoPanelDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Apto 102' })
  nombre!: string;
}

export class InmuebleMorosoPanelDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Calle 45 # 12-30' })
  direccion!: string;
}

export class InquilinoMorosoPanelDto {
  /** El nombre que guarda el contrato (lo que firmó el arrendador), nunca el perfil global. */
  @ApiProperty({ example: 'Camilo Pardo' })
  nombre!: string;
}

export class PeriodoMorosoPanelDto {
  /** Primer día del mes que cubre. */
  @ApiProperty({ example: '2027-02-01' })
  periodo!: string;

  @ApiProperty({ enum: ['VENCIDO', 'PARCIAL'], example: 'PARCIAL' })
  estado!: 'VENCIDO' | 'PARCIAL';

  /** Canon del período − aprobado. */
  @ApiProperty({ example: 600000 })
  saldo_centavos!: number;
}

export class MorosoPanelDto {
  @ApiProperty()
  contrato_id!: string;

  @ApiProperty({ type: () => UnidadMorosoPanelDto })
  unidad!: UnidadMorosoPanelDto;

  @ApiProperty({ type: () => InmuebleMorosoPanelDto })
  inmueble!: InmuebleMorosoPanelDto;

  /** null si el contrato no guarda el nombre del inquilino. */
  @ApiProperty({ type: () => InquilinoMorosoPanelDto, nullable: true })
  inquilino!: InquilinoMorosoPanelDto | null;

  /** Períodos VENCIDO o PARCIAL del contrato. */
  @ApiProperty({ example: 2 })
  periodos!: number;

  /** Lo que debe: suma de (canon del período − aprobado). Misma regla que `mora.total_centavos`. */
  @ApiProperty({ example: 1600000 })
  monto_centavos!: number;

  /** Días (de Bogotá) desde la fecha límite del período en mora más antiguo hasta hoy; siempre ≥ 1. */
  @ApiProperty({ example: 38 })
  dias_mora!: number;

  /** Primer día del mes del período en mora más antiguo. */
  @ApiProperty({ example: '2027-02-01' })
  periodo_mas_antiguo!: string;

  /** El teléfono que guarda el contrato, nunca el del perfil global; null si está vacío. */
  @ApiProperty({ type: String, nullable: true, example: '3001234567' })
  telefono!: string | null;

  /** Los períodos en mora, del más antiguo al más reciente; sus saldos suman `monto_centavos`. */
  @ApiProperty({ type: () => [PeriodoMorosoPanelDto] })
  periodos_detalle!: PeriodoMorosoPanelDto[];
}

export class MesAnioPanelDto {
  @ApiProperty({ example: '2027-02' })
  mes!: string;

  /** Pagos APROBADOS con fecha_reportada en ese mes del año en curso. */
  @ApiProperty({ example: 3400000 })
  actual_centavos!: number;

  /** Pagos APROBADOS con fecha_reportada en el mismo mes (completo) del año anterior. */
  @ApiProperty({ example: 3000000 })
  anterior_centavos!: number;
}

export class AnioPanelDto {
  /** Año en curso en Bogotá. */
  @ApiProperty({ example: 2027 })
  anio!: number;

  /** Un elemento por mes, de enero al mes actual inclusive. */
  @ApiProperty({ type: () => [MesAnioPanelDto] })
  meses!: MesAnioPanelDto[];

  /** Del 1 de enero hasta hoy. */
  @ApiProperty({ example: 10800000 })
  total_actual_centavos!: number;

  /** Del 1 de enero hasta el mismo día del año anterior (un 29 de febrero se compara con el 28). */
  @ApiProperty({ example: 9000000 })
  total_anterior_centavos!: number;

  /** (actual − anterior) / anterior × 100, entero redondeado; null si el año anterior suma 0. */
  @ApiProperty({ type: Number, nullable: true, example: 20 })
  variacion_porcentual!: number | null;
}

export class MesInmueblePanelDto {
  @ApiProperty({ example: '2027-02' })
  mes!: string;

  @ApiProperty({ example: 3200000 })
  ingresos_centavos!: number;
}

export class InmueblePanelDto {
  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty({ example: 'Calle 45 # 12-30' })
  direccion!: string;

  /** Como `anio.total_actual_centavos`, solo de los contratos de este inmueble (también los cerrados). */
  @ApiProperty({ example: 6400000 })
  ingresos_anio_centavos!: number;

  /** De enero al mes actual, también los que están en 0; suman `ingresos_anio_centavos`. */
  @ApiProperty({ type: () => [MesInmueblePanelDto] })
  meses!: MesInmueblePanelDto[];

  @ApiProperty({ example: 4 })
  unidades!: number;

  /** Unidades con un contrato ACTIVO. */
  @ApiProperty({ example: 3 })
  ocupadas!: number;
}

export class UnidadOcupacionPanelDto {
  @ApiProperty()
  unidad_id!: string;

  @ApiProperty({ example: 'Apto 101' })
  nombre!: string;

  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty({ example: 'Calle 45 # 12-30' })
  inmueble_direccion!: string;

  /**
   * EN_MORA: contrato ACTIVO con algún período VENCIDO o PARCIAL. AL_DIA: contrato ACTIVO sin mora.
   * PROGRAMADA: sin contrato ACTIVO pero con uno PROGRAMADO. LIBRE: el resto.
   */
  @ApiProperty({
    enum: ESTADOS_OCUPACION_UNIDAD,
    enumName: 'EstadoOcupacionUnidad',
    example: 'AL_DIA',
  })
  estado!: EstadoOcupacionUnidad;

  /**
   * Solo si está LIBRE: el día siguiente al fin real de su último contrato no cancelado (la fecha efectiva si
   * terminó antes). null si no está LIBRE o nunca tuvo contrato.
   */
  @ApiProperty({ type: String, nullable: true, example: '2027-03-01' })
  libre_desde!: string | null;
}

export class SolicitudesAbiertasPanelDto {
  /** Solicitudes de mantenimiento PENDIENTE o EN_PROCESO. */
  @ApiProperty({ example: 3 })
  total!: number;

  /** De esas, las de urgencia ALTO (la más alta). */
  @ApiProperty({ example: 1 })
  urgentes!: number;
}

export class OcupacionPanelDto {
  /** Todas las unidades de sus inmuebles, también la "Unidad principal" sin completar. */
  @ApiProperty({ example: 8 })
  unidades!: number;

  /** Unidades con un contrato ACTIVO. */
  @ApiProperty({ example: 4 })
  ocupadas!: number;

  @ApiProperty({ example: 4 })
  libres!: number;

  /** De las libres, las que ya tienen un contrato PROGRAMADO (no bloquea la unidad). */
  @ApiProperty({ example: 1 })
  con_contrato_programado!: number;

  /** ocupadas / unidades × 100, entero redondeado; null sin unidades. */
  @ApiProperty({ type: Number, nullable: true, example: 50 })
  porcentaje!: number | null;

  /** Todas las unidades, por dirección del inmueble y nombre. */
  @ApiProperty({ type: () => [UnidadOcupacionPanelDto] })
  unidades_detalle!: UnidadOcupacionPanelDto[];
}

export class MoraPanelDto {
  /** Contratos con al menos un período VENCIDO o PARCIAL, en cualquier estado (también los ya cerrados). */
  @ApiProperty({ example: 2 })
  contratos!: number;

  /** Períodos VENCIDO o PARCIAL; un período EN_REVISION no es mora. */
  @ApiProperty({ example: 4 })
  periodos!: number;

  /** Suma de (canon del período − aprobado), nunca negativa. */
  @ApiProperty({ example: 3600000 })
  total_centavos!: number;
}

export class TendenciaMesDto {
  @ApiProperty({ example: '2027-03' })
  mes!: string;

  /** Pagos APROBADOS cuya fecha_reportada cae en ese mes. */
  @ApiProperty({ example: 3400000 })
  ingresos_centavos!: number;
}

export class ContratoPendienteDto {
  @ApiProperty()
  contrato_id!: string;

  /** Nombre de la unidad. */
  @ApiProperty({ example: 'Apto 101' })
  unidad!: string;

  /** Dirección del inmueble. */
  @ApiProperty({ example: 'Calle 45 # 12-30' })
  inmueble!: string;

  @ApiProperty({ example: '2027-03-31' })
  fecha_fin!: string;
}

export class IncrementoDisponibleDto {
  @ApiProperty()
  contrato_id!: string;

  @ApiProperty({ example: 'Apto 101' })
  unidad!: string;

  @ApiProperty({ example: 'Calle 45 # 12-30' })
  inmueble!: string;

  /** 12 meses después del último incremento o del inicio del contrato. */
  @ApiProperty({ example: '2027-03-01' })
  disponible_desde!: string;

  /** true si falta el IPC del año anterior: aplicar el incremento respondería 409 IPC_NO_CONFIGURADO. */
  @ApiProperty({ example: false })
  ipc_faltante!: boolean;
}

export class ContratosPorVencerPanelDto {
  /** Total real (la lista se limita a 5). */
  @ApiProperty({ example: 1 })
  cantidad!: number;

  /** Los 5 que vencen primero, por fecha de fin ascendente. */
  @ApiProperty({ type: () => [ContratoPendienteDto] })
  contratos!: ContratoPendienteDto[];
}

export class IncrementosDisponiblesPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  /** Los 5 que lo tienen disponible desde hace más tiempo. */
  @ApiProperty({ type: () => [IncrementoDisponibleDto] })
  contratos!: IncrementoDisponibleDto[];
}

export class TerminacionesPorConfirmarPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [ContratoPendienteDto] })
  contratos!: ContratoPendienteDto[];
}

export class ContratosPorDecidirPanelDto {
  /** Los mismos de `GET /contratos/por-decidir`. */
  @ApiProperty({ example: 1 })
  cantidad!: number;

  /** La próxima fecha límite para avisar que no ha pasado; `null` si no hay. */
  @ApiProperty({ type: String, nullable: true, example: '2026-12-31' })
  fecha_limite_mas_cercana!: string | null;
}

export class PendientesPanelDto {
  /** Pagos en estado PENDIENTE de todos sus contratos. */
  @ApiProperty({ example: 2 })
  comprobantes_por_validar!: number;

  /** Solicitudes de mantenimiento en estado PENDIENTE (no cuenta las EN_PROCESO). */
  @ApiProperty({ example: 2 })
  mantenimientos_pendientes!: number;

  /** Solicitudes abiertas (PENDIENTE y EN_PROCESO) y cuántas son urgentes. */
  @ApiProperty({ type: () => SolicitudesAbiertasPanelDto })
  solicitudes_abiertas!: SolicitudesAbiertasPanelDto;

  /** Contratos ACTIVO con fecha de fin entre hoy y dentro de 30 días. */
  @ApiProperty({ type: () => ContratosPorVencerPanelDto })
  contratos_por_vencer!: ContratosPorVencerPanelDto;

  /** Contratos cerca de su fin sin aviso ni terminación acordada. */
  @ApiProperty({ type: () => ContratosPorDecidirPanelDto })
  contratos_por_decidir!: ContratosPorDecidirPanelDto;

  /** Contratos ACTIVO con 12 meses cumplidos desde el último incremento (o el inicio): ya se puede aplicar uno. */
  @ApiProperty({ type: () => IncrementosDisponiblesPanelDto })
  incrementos_disponibles!: IncrementosDisponiblesPanelDto;

  /** Terminaciones anticipadas pedidas por el inquilino que el arrendador aún no confirma. */
  @ApiProperty({ type: () => TerminacionesPorConfirmarPanelDto })
  terminaciones_por_confirmar!: TerminacionesPorConfirmarPanelDto;

  /** Desacuerdos sobre un pago o sobre el saldo de antes que nadie ha cerrado. */
  @ApiProperty({ type: () => DesacuerdosDelPanelDto })
  desacuerdos_abiertos!: DesacuerdosDelPanelDto;

  /** Partes de un recibo que el inquilino dice que dio y falta decir si llegaron. */
  @ApiProperty({ type: () => PartesDelPanelDto })
  partes_por_confirmar!: PartesDelPanelDto;

  /** Reclamos sobre una parte, sin responder. */
  @ApiProperty({ type: () => ReclamosDelPanelDto })
  reclamos_de_partes!: ReclamosDelPanelDto;

  /** Servicios que el inquilino dice que pagó, sin comprobante y sin confirmar. */
  @ApiProperty({ type: () => ServiciosDelPanelDto })
  servicios_por_confirmar!: ServiciosDelPanelDto;

  /** Quién paga un arreglo: lo que propuso el inquilino y falta responder. */
  @ApiProperty({ type: () => CobrosDelPanelDto })
  cobros_por_responder!: CobrosDelPanelDto;

  /** Acuerdos de pago que propuso el inquilino, o que pidió terminar. */
  @ApiProperty({ type: () => AcuerdosDelPanelDto })
  acuerdos_por_responder!: AcuerdosDelPanelDto;

  /** Cuotas de un acuerdo vigente que ya vencieron sin completarse. */
  @ApiProperty({ type: () => CuotasDelPanelDto })
  cuotas_vencidas!: CuotasDelPanelDto;
}

export class InmuebleDelMesPanelDto {
  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty({ example: 1200000 })
  ingresos_centavos!: number;
}

export class MesDeLaVentanaPanelDto {
  @ApiProperty({ example: '2026-04' })
  mes!: string;

  /** Pagos APROBADOS con fecha_reportada en ese mes. */
  @ApiProperty({ example: 3400000 })
  actual_centavos!: number;

  /** Lo mismo, en ese mes del año anterior. */
  @ApiProperty({ example: 3000000 })
  anterior_centavos!: number;

  /** Todos los inmuebles, en el orden de `por_inmueble` del Panel (ahí está la dirección); suman `actual_centavos`. */
  @ApiProperty({ type: () => [InmuebleDelMesPanelDto] })
  por_inmueble!: InmuebleDelMesPanelDto[];
}

/** Lo recibido en los meses terminados de la ventana y en los mismos meses del año anterior. */
export class ComparacionDeMesesPanelDto {
  @ApiProperty({ example: '2026-04' })
  desde!: string;

  @ApiProperty({ example: '2027-02' })
  hasta!: string;

  /** Cuántos meses se comparan: hasta 11. */
  @ApiProperty({ example: 11 })
  meses!: number;

  @ApiProperty({ example: 37400000 })
  actual_centavos!: number;

  @ApiProperty({ example: 33000000 })
  anterior_centavos!: number;
}

export class MesDePruebaPanelDto {
  @ApiProperty({ example: '2026-04' })
  mes!: string;

  @ApiProperty({ example: 0 })
  actual_centavos!: number;

  @ApiProperty({ example: 0 })
  anterior_centavos!: number;
}

export class InmuebleDePruebaPanelDto {
  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty({ example: 0 })
  ingresos_anio_centavos!: number;
}

/**
 * Cuánto de las cifras del Panel se pagó en línea de prueba: no entró plata de verdad. Ya está sumado en ellas; muéstralo
 * siempre que no sea cero. Todo en centavos y 0 si no hay nada.
 */
export class DePruebaDelPanelDto {
  /** De `ingresos_mes_centavos`. */
  @ApiProperty({ example: 0 })
  ingresos_mes_centavos!: number;

  /** De `recaudo.aprobado_centavos`. */
  @ApiProperty({ example: 0 })
  recaudo_aprobado_centavos!: number;

  /** De `anio.total_actual_centavos`. */
  @ApiProperty({ example: 0 })
  total_anio_centavos!: number;

  /** De `anio.total_anterior_centavos`. */
  @ApiProperty({ example: 0 })
  total_anio_anterior_centavos!: number;

  /** De `ultimos_12_meses`, en el mismo orden. Sirve también para `tendencia` y `anio.meses`. */
  @ApiProperty({ type: () => [MesDePruebaPanelDto] })
  ultimos_12_meses!: MesDePruebaPanelDto[];

  /** De `por_inmueble`, en el mismo orden. */
  @ApiProperty({ type: () => [InmuebleDePruebaPanelDto] })
  por_inmueble!: InmuebleDePruebaPanelDto[];
}

/** El Panel del arrendador, calculado para el día de hoy en Bogotá. */
export class PanelArrendadorDto {
  /** Mes actual de Bogotá. */
  @ApiProperty({ example: '2027-03' })
  mes!: string;

  @ApiProperty({ example: '2027-03-15' })
  calculado_para!: string;

  /**
   * Caja real del mes: suma de los pagos APROBADOS cuya fecha_reportada cae en el mes, sin tope por
   * canon. Puede diferir de `recaudo.aprobado_centavos`, que mira los períodos que vencen en el mes
   * y limita cada uno a su canon.
   */
  @ApiProperty({ example: 3400000 })
  ingresos_mes_centavos!: number;

  /** Recaudo esperado frente al real de los períodos del mes: esperado = aprobado + en revisión + sin reportar. */
  @ApiProperty({ type: () => RecaudoPanelDto })
  recaudo!: RecaudoPanelDto;

  @ApiProperty({ type: () => OcupacionPanelDto })
  ocupacion!: OcupacionPanelDto;

  /** Cartera en mora (de cualquier mes) calculada al día de hoy. */
  @ApiProperty({ type: () => MoraPanelDto })
  mora!: MoraPanelDto;

  /**
   * Quién me debe: hasta 50 contratos en mora (el total es `mora.contratos`), por monto descendente,
   * luego días de mora descendente y luego contrato_id. Incluye contratos ya cerrados con deuda.
   */
  @ApiProperty({ type: () => [MorosoPanelDto] })
  morosos!: MorosoPanelDto[];

  /** Siempre 6 meses, del más antiguo al actual, con los ingresos (caja real) de cada uno. */
  @ApiProperty({ type: () => [TendenciaMesDto] })
  tendencia!: TendenciaMesDto[];

  /** Cómo va el año: ingresos (caja real) del año en curso frente al anterior, mes a mes. */
  @ApiProperty({ type: () => AnioPanelDto })
  anio!: AnioPanelDto;

  /** Todos los inmuebles (también sin ingresos), por ingresos del año descendente y luego dirección. */
  @ApiProperty({ type: () => [InmueblePanelDto] })
  por_inmueble!: InmueblePanelDto[];

  /** Siempre 12 meses seguidos, del más antiguo al actual: no se corta en enero como `anio`. */
  @ApiProperty({ type: () => [MesDeLaVentanaPanelDto] })
  ultimos_12_meses!: MesDeLaVentanaPanelDto[];

  /** null si hace un año no se llevaban las cuentas aquí: no hay con qué comparar. */
  @ApiProperty({ type: () => ComparacionDeMesesPanelDto, nullable: true })
  comparacion_12_meses!: ComparacionDeMesesPanelDto | null;

  /** Cuánto de todo lo anterior es de pagos en línea de prueba. */
  @ApiProperty({ type: () => DePruebaDelPanelDto })
  de_prueba!: DePruebaDelPanelDto;

  @ApiProperty({ type: () => PendientesPanelDto })
  pendientes!: PendientesPanelDto;
}
