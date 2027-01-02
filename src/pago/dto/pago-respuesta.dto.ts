import { ApiProperty } from '@nestjs/swagger';
import {
  ConceptoPago,
  EstadoContrato,
  EstadoPago,
  MedioHecho,
  MedioPago,
  MotivoAnulacionPago,
  MotivoRechazoPago,
  RespuestaInquilinoPago,
  RolSolicitante,
  TipoDocumentoIdentidad,
  TipoPlantillaContrato,
  TipoUnidad,
  UsoPermitido,
} from '@prisma/client';
import { QueDocumentoEs } from '../../inquilino/dto/tipo-documento.decorator';
import { DesacuerdoDto } from '../desacuerdo/dto';
import {
  SITUACIONES_PAGO,
  type SituacionPago,
} from '../desacuerdo/situacion-pago';

// Respuestas de los endpoints de pagos (B-57, parte de pagos). Las clases solo DESCRIBEN lo que ya
// devuelve el servicio (src/pago/pago.service.ts, INCLUDE_PAGO y exponerUrlFirmada): no cambian
// nada. Los decoradores van explícitos para que el esquema salga igual con o sin el plugin de Swagger.

const ESTADOS_PERIODO = [
  'PAGADO',
  'EN_REVISION',
  'PENDIENTE',
  'VENCIDO',
  'PARCIAL',
] as const;

/** El período que cubre el pago, tal como lo calcula el estado de cuenta del contrato. */
export class PeriodoCuentaDto {
  /** Canon que rige en ese período (el del historial de incrementos, no el de hoy). */
  @ApiProperty({ example: 1500000 })
  canon_vigente_centavos!: number;

  /** Fecha límite de pago del período (día calendario, medianoche UTC). */
  @ApiProperty({ type: String, format: 'date-time' })
  fecha_limite!: Date;

  /** Suma de los pagos APROBADOS del período. */
  @ApiProperty({ example: 0 })
  monto_aprobado_centavos!: number;

  @ApiProperty({ enum: ESTADOS_PERIODO, enumName: 'EstadoPeriodoPago' })
  estado!: (typeof ESTADOS_PERIODO)[number];
}

export class InmuebleDePagoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  direccion!: string;

  @ApiProperty()
  ciudad!: string;
}

export class UnidadDePagoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  inmueble_id!: string;

  @ApiProperty()
  nombre!: string;

  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad' })
  tipo!: TipoUnidad;

  /** Decimal: llega como texto. */
  @ApiProperty({ type: String, nullable: true })
  metros_cuadrados!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  numero_habitaciones!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  numero_banos!: number | null;

  @ApiProperty()
  canon_base_centavos!: number;

  @ApiProperty({ type: Number, nullable: true })
  ocupantes_maximos!: number | null;

  /** null si no se ha dicho. */
  @ApiProperty({ type: Boolean, nullable: true })
  acepta_mascotas!: boolean | null;

  @ApiProperty({ enum: UsoPermitido, enumName: 'UsoPermitido' })
  uso_permitido!: UsoPermitido;

  /** URL firmada de la foto principal, o null (nunca la ruta interna). */
  @ApiProperty({ type: String, nullable: true })
  foto_principal_url!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: () => InmuebleDePagoDto })
  inmueble!: InmuebleDePagoDto;
}

/** Nombre, cédula y teléfono de la COPIA del contrato (lo que escribió el arrendador). */
export class InquilinoDePagoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  nombre!: string;

  /** null si el arriendo se registró sin cédula. */
  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  @QueDocumentoEs()
  tipo_documento!: TipoDocumentoIdentidad | null;

  @ApiProperty()
  telefono!: string;
}

export class ContratoDePagoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    enum: TipoPlantillaContrato,
    enumName: 'TipoPlantillaContrato',
  })
  tipo_plantilla!: TipoPlantillaContrato;

  /** Canon VIGENTE hoy (no el del período del pago: para eso, `periodo_cuenta`). */
  @ApiProperty()
  canon_centavos!: number;

  @ApiProperty()
  dia_pago!: number;

  @ApiProperty()
  forma_pago!: string;

  @ApiProperty({ type: Number, nullable: true })
  deposito_centavos!: number | null;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_inicio!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_fin!: Date;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty({ type: () => UnidadDePagoDto })
  unidad!: UnidadDePagoDto;

  @ApiProperty({ type: () => InquilinoDePagoDto })
  inquilino!: InquilinoDePagoDto;
}

/**
 * Un pago sin el bloque `contrato`: es la forma de la respuesta 201 de `POST /pagos` (y de la
 * repetición idempotente). Los demás endpoints devuelven `PagoRespuestaDto`.
 */
export class PagoCreadoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  arrendador_id!: string;

  @ApiProperty()
  contrato_id!: string;

  @ApiProperty({ example: 1500000 })
  monto_centavos!: number;

  /** Día en que se pagó (medianoche UTC). */
  @ApiProperty({ type: String, format: 'date-time' })
  fecha_reportada!: Date;

  /** Primer día del mes que cubre (medianoche UTC). */
  @ApiProperty({ type: String, format: 'date-time' })
  periodo!: Date;

  /** SALDO_ANTERIOR, ARREGLO o CUOTA_ACUERDO: abona al saldo de antes, a un cobro aparte o a una cuota, no a un mes (`periodo` no se muestra y `periodo_cuenta` es null). */
  @ApiProperty({ enum: ConceptoPago, enumName: 'ConceptoPago' })
  concepto!: ConceptoPago;

  /** Solo con ARREGLO: a qué cobro de un arreglo abona. */
  @ApiProperty({ type: String, nullable: true })
  cobro_arreglo_id!: string | null;

  /** Solo con CUOTA_ACUERDO: qué cuota de un acuerdo de pago paga. */
  @ApiProperty({ type: String, nullable: true })
  cuota_id!: string | null;

  @ApiProperty({ enum: EstadoPago, enumName: 'EstadoPago' })
  estado!: EstadoPago;

  /**
   * Referencia de pago del período que cubre (P1-B1): "REF-XXXXX-XXXXX", la que el inquilino escribe en
   * su transferencia. La misma para el mismo contrato y período.
   */
  @ApiProperty({ example: 'REF-7K3QX-M9R2P' })
  referencia!: string;

  /** Solo los pagos RECHAZADO traen valor; los rechazos anteriores a B-59 quedan en null. */
  @ApiProperty({
    enum: MotivoRechazoPago,
    enumName: 'MotivoRechazoPago',
    nullable: true,
  })
  motivo_rechazo!: MotivoRechazoPago | null;

  @ApiProperty({ type: String, nullable: true })
  mensaje_rechazo!: string | null;

  /**
   * Cuándo el arrendador lo aprobó o no lo aprobó. null si sigue pendiente, si otro reporte lo reemplazó o si
   * se resolvió antes de que RentCheck guardara este dato (no se sabe cuándo).
   */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resuelto_en!: Date | null;

  /**
   * Lo que se le dice a la persona. EN_DESACUERDO manda sobre los demás mientras el desacuerdo siga abierto, pero no
   * cambia la cuenta: para sumar se mira `estado`.
   */
  @ApiProperty({ enum: SITUACIONES_PAGO, enumName: 'SituacionPago' })
  situacion!: SituacionPago;

  /** null si no se dijo (todos los pagos anteriores a esta función). */
  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago', nullable: true })
  medio!: MedioPago | null;

  /** `true`: se pagó en línea de prueba y no entró plata de verdad. Dilo siempre que muestres el pago. */
  @ApiProperty()
  es_de_prueba!: boolean;

  /** INQUILINO: lo reportó. ARRENDADOR: lo anotó y nació aprobado. */
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  quien_anoto!: RolSolicitante;

  /** Si lo anotó alguien que le ayuda a quien arrienda, la frase para mostrar; null en los demás. */
  @ApiProperty({ type: String, nullable: true, example: 'Lo anotó Paola' })
  lo_anoto!: string | null;

  @ApiProperty({ type: String, nullable: true })
  entregado_por!: string | null;

  @ApiProperty({ type: String, nullable: true })
  recibido_por!: string | null;

  /** Qué respondió el inquilino a un pago que anotó el arrendador; null si no ha respondido. */
  @ApiProperty({
    enum: RespuestaInquilinoPago,
    enumName: 'RespuestaInquilinoPago',
    nullable: true,
  })
  respuesta_inquilino!: RespuestaInquilinoPago | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  respondido_en!: Date | null;

  /** APP: desde su cuenta. ENLACE: se respondió desde un enlace privado, no desde la cuenta. */
  @ApiProperty({ enum: MedioHecho, enumName: 'MedioHecho', nullable: true })
  respondido_medio!: MedioHecho | null;

  /** Solo los pagos ANULADO traen valor. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  anulado_en!: Date | null;

  @ApiProperty({
    enum: MotivoAnulacionPago,
    enumName: 'MotivoAnulacionPago',
    nullable: true,
  })
  motivo_anulacion!: MotivoAnulacionPago | null;

  @ApiProperty({ type: String, nullable: true })
  mensaje_anulacion!: string | null;

  /** El desacuerdo más reciente del pago, abierto o cerrado, con lo que contó cada parte; null si nunca hubo. */
  @ApiProperty({ type: () => DesacuerdoDto, nullable: true })
  desacuerdo!: DesacuerdoDto | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  actualizado_en!: Date;

  /** URL firmada del comprobante (caduca), o null si no hay archivo o falló la firma. Nunca la ruta interna. */
  @ApiProperty({ type: String, nullable: true })
  comprobante_url!: string | null;

  /** Tipo del comprobante, derivado de la extensión del archivo guardado. null si no se puede saber. */
  @ApiProperty({
    enum: ['IMAGEN', 'PDF'],
    enumName: 'ComprobanteTipo',
    nullable: true,
  })
  comprobante_tipo!: 'IMAGEN' | 'PDF' | null;

  /** null solo si el cálculo del estado de cuenta no genera el período del pago. */
  @ApiProperty({ type: () => PeriodoCuentaDto, nullable: true })
  periodo_cuenta!: PeriodoCuentaDto | null;

  /** Lo que se acordó descontar de ese mes por un arreglo; 0 si nada. Falta: canon − descuento − aprobado. */
  @ApiProperty()
  descuento_del_mes_centavos!: number;
}

/** Un pago con los datos de su contrato, su unidad, su inmueble y su inquilino. */
export class PagoRespuestaDto extends PagoCreadoDto {
  @ApiProperty({ type: () => ContratoDePagoDto })
  contrato!: ContratoDePagoDto;
}
