import { ApiProperty, PickType } from '@nestjs/swagger';
import {
  CategoriaGasto,
  ConceptoPago,
  EstadoAnuncio,
  EstadoContrato,
  EstadoConversacion,
  EstadoIntentoPago,
  EstadoPago,
  EstadoParte,
  EstadoSolicitudMantenimiento,
  EstadoVisita,
  GrupoAviso,
  MedioAceptacionPolitica,
  MedioPago,
  ModoServicio,
  MotivoCierreAnuncio,
  MotivoCierreConversacion,
  MotivoReclamoParte,
  PermisoAyudante,
  RespuestaInquilinoPago,
  RespuestaArreglo,
  RespuestaOpinion,
  RolSolicitante,
  TipoDocumentoIdentidad,
  TipoHecho,
  TipoSeguimientoArreglo,
  TipoServicio,
  UrgenciaMantenimiento,
} from '@prisma/client';
import { AcuerdoDto } from '../../acuerdo/dto/acuerdo.dto';
import { CuotaDto } from '../../common/dto-acuerdo-vigente';
import { PresentacionDto } from '../../conversacion/dto/conversacion.dto';
import { ResumenActaDto } from '../../entrega/dto/entrega.dto';
import { SoporteDto } from '../../expediente/dto/expediente.dto';
import { DatosFichaDto } from '../../inmueble/ficha/dto/ficha.dto';
import {
  DanoPropioDto,
  FotoPropiaDto,
  InvitacionArriendoDto,
  MiArriendoResumenDto,
  PagoPropioDto,
} from '../../mi-arriendo/dto/mi-arriendo.dto';
import { InvitacionTomadaDto } from '../../mi-arriendo/dto/invitacion.dto';
import { BusquedaGuardadaDto } from '../../portal/avisame/dto';
import { ReporteHechoDto } from '../../reporte/dto/reporte.dto';
import { CobroArregloDto } from '../../solicitud-mantenimiento/dto/cobro-arreglo.dto';
import { AnulacionPazYSalvoDto } from '../../recibo/dto/anulacion-paz-y-salvo.dto';

// Respuesta de GET /cuenta/mis-datos (BK1 F5). Los archivos se nombran, no se incluyen: se abren desde la app.
// Dinero en centavos; los días van como AAAA-MM-DD y los momentos como fecha y hora.

export class MiCuentaDto {
  @ApiProperty()
  nombre!: string;

  @ApiProperty({ type: String, nullable: true })
  correo!: string | null;

  @ApiProperty({ type: Date, nullable: true })
  correo_verificado_en!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  telefono!: string | null;

  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  /** Qué documento es `cedula`; nulo si no la tiene. */
  @ApiProperty({
    enum: TipoDocumentoIdentidad,
    enumName: 'TipoDocumentoIdentidad',
    nullable: true,
  })
  tipo_documento!: TipoDocumentoIdentidad | null;

  @ApiProperty()
  tiene_foto_de_cedula!: boolean;

  /** Solo quien arrienda: si dejó que le hagan pagos de prueba en línea. */
  @ApiProperty()
  acepta_pago_en_linea!: boolean;

  /** Solo quien arrienda. */
  @ApiProperty({ type: String, nullable: true })
  llave_breb!: string | null;

  /** Solo quien arrienda, si la escribió. */
  @ApiProperty({ type: String, nullable: true })
  matricula_arrendador!: string | null;

  @ApiProperty()
  creada_en!: Date;
}

export class MiAceptacionDto {
  @ApiProperty()
  version!: string;

  @ApiProperty({
    enum: MedioAceptacionPolitica,
    enumName: 'MedioAceptacionPolitica',
  })
  medio!: MedioAceptacionPolitica;

  @ApiProperty()
  aceptada_en!: Date;
}

export class MiServicioDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ enum: ModoServicio, enumName: 'ModoServicio' })
  modo!: ModoServicio;

  @ApiProperty({ type: String, nullable: true })
  numero_cuenta!: string | null;

  @ApiProperty({ example: '2026-12' })
  desde!: string;
}

export class MiFacturaServicioDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ example: '2026-12' })
  mes!: string;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty()
  deuda_anterior_centavos!: number;

  @ApiProperty({ type: String, nullable: true })
  numero_cuenta!: string | null;

  @ApiProperty({ type: String, nullable: true })
  numero_factura!: string | null;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  subida_por!: RolSolicitante;

  @ApiProperty({ type: String, nullable: true, example: '2026-12-10' })
  pagada_en!: string | null;

  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  pago_anotado_por!: RolSolicitante | null;

  @ApiProperty()
  tiene_foto!: boolean;

  @ApiProperty()
  tiene_comprobante!: boolean;

  @ApiProperty()
  anulada!: boolean;

  /** Lo que se escribió al anularla. */
  @ApiProperty({ type: String, nullable: true })
  mensaje!: string | null;
}

export class MiReclamoDto {
  @ApiProperty({ enum: MotivoReclamoParte, enumName: 'MotivoReclamoParte' })
  motivo!: MotivoReclamoParte;

  @ApiProperty({ type: String, nullable: true })
  texto!: string | null;

  @ApiProperty()
  tiene_foto!: boolean;

  @ApiProperty({ type: String, nullable: true })
  respuesta!: string | null;

  @ApiProperty()
  creado_en!: Date;
}

export class MiParteDeReciboDto {
  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ example: '2026-12' })
  mes!: string;

  /** Cada cambio del reparto es una versión. */
  @ApiProperty()
  version!: number;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty()
  entregado_centavos!: number;

  @ApiProperty({ enum: EstadoParte, enumName: 'EstadoParte' })
  estado!: EstadoParte;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago', nullable: true })
  medio!: MedioPago | null;
}

export class MiUnidadDto {
  @ApiProperty()
  nombre!: string;

  @ApiProperty()
  tipo!: string;

  @ApiProperty()
  canon_base_centavos!: number;

  @ApiProperty({ type: () => DatosFichaDto })
  ficha!: DatosFichaDto;

  /** El espacio de cada foto de la ficha. */
  @ApiProperty({ type: [String] })
  fotos_de_la_ficha!: string[];

  /** Quién paga cada servicio, con sus cambios. */
  @ApiProperty({ type: () => [MiServicioDto] })
  servicios!: MiServicioDto[];
}

export class MiInmuebleDto {
  @ApiProperty()
  direccion!: string;

  @ApiProperty({ type: String, nullable: true })
  barrio!: string | null;

  @ApiProperty()
  ciudad!: string;

  @ApiProperty({ type: Number, nullable: true })
  estrato!: number | null;

  @ApiProperty({ type: String, nullable: true })
  matricula_inmobiliaria!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  avaluo_catastral_centavos!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  avaluo_anio!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  valor_comercial_centavos!: number | null;

  @ApiProperty({ type: () => [MiUnidadDto] })
  unidades!: MiUnidadDto[];

  /** Tipos de los documentos guardados. */
  @ApiProperty({ type: [String] })
  documentos!: string[];

  /** Las que son de varias unidades. Las de cada arriendo van en su contrato. */
  @ApiProperty({ type: () => [MiFacturaServicioDto] })
  facturas_compartidas!: MiFacturaServicioDto[];
}

export class PersonaDelContratoDto {
  @ApiProperty()
  nombre!: string;

  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  /** Qué documento es `cedula`; nulo si no la tiene. */
  @ApiProperty({
    enum: TipoDocumentoIdentidad,
    enumName: 'TipoDocumentoIdentidad',
    nullable: true,
  })
  tipo_documento!: TipoDocumentoIdentidad | null;

  @ApiProperty()
  telefono!: string;
}

export class MiPagoDto {
  @ApiProperty({ example: '2026-12-01' })
  mes!: string;

  @ApiProperty({ enum: ConceptoPago, enumName: 'ConceptoPago' })
  concepto!: ConceptoPago;

  @ApiProperty()
  monto_centavos!: number;

  @ApiProperty({ example: '2026-12-05' })
  fecha!: string;

  @ApiProperty({ enum: EstadoPago, enumName: 'EstadoPago' })
  estado!: EstadoPago;

  @ApiProperty({ enum: MedioPago, enumName: 'MedioPago', nullable: true })
  medio!: MedioPago | null;

  /** Se hizo en línea, de prueba: no entró plata de verdad. */
  @ApiProperty()
  es_de_prueba!: boolean;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  registrado_por!: RolSolicitante;

  @ApiProperty({ type: String, nullable: true })
  entregado_por!: string | null;

  @ApiProperty({ type: String, nullable: true })
  recibido_por!: string | null;

  /** Lo que escribió quien arrienda al no aprobarlo o al anularlo. */
  @ApiProperty({ type: String, nullable: true })
  mensaje!: string | null;

  @ApiProperty({
    enum: RespuestaInquilinoPago,
    enumName: 'RespuestaInquilinoPago',
    nullable: true,
  })
  respuesta!: RespuestaInquilinoPago | null;

  @ApiProperty()
  tiene_comprobante!: boolean;

  /** Etiqueta del recibo, si ya se emitió. */
  @ApiProperty({ type: String, nullable: true, example: 'R-000123' })
  recibo!: string | null;
}

export class MiPazYSalvoDto {
  @ApiProperty({ example: 'PS-000045' })
  numero!: string;

  @ApiProperty({ type: String, nullable: true, example: '2026-12-05' })
  hasta!: string | null;

  /** Lo que escribió quien arrienda. Solo en el completo. */
  @ApiProperty({ type: String, nullable: true })
  estado_del_lugar!: string | null;

  @ApiProperty({ type: Boolean, nullable: true })
  llaves_devueltas!: boolean | null;

  @ApiProperty({ type: Number, nullable: true })
  juegos_de_llaves!: number | null;

  /** Las veces que se pidió anularlo. */
  @ApiProperty({ type: () => [AnulacionPazYSalvoDto] })
  anulaciones!: AnulacionPazYSalvoDto[];
}

export class MiVersionDto {
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  autor!: RolSolicitante;

  @ApiProperty({ type: String, nullable: true })
  texto!: string | null;

  @ApiProperty()
  tiene_foto!: boolean;

  @ApiProperty()
  creada_en!: Date;
}

export class MiSeguimientoDto {
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  autor!: RolSolicitante;

  @ApiProperty({
    enum: TipoSeguimientoArreglo,
    enumName: 'TipoSeguimientoArreglo',
  })
  tipo!: TipoSeguimientoArreglo;

  @ApiProperty({ type: String, nullable: true })
  texto!: string | null;

  @ApiProperty()
  creado_en!: Date;
}

export class MiCobroDeArregloDto extends PickType(CobroArregloDto, [
  'propuesto_por',
  'valor_centavos',
  'motivo',
  'estado',
  'creado_en',
  'perdonado_en',
] as const) {
  @ApiProperty({ type: Number, nullable: true })
  perdonado_centavos!: number | null;
}

export class MiArregloDto {
  @ApiProperty()
  unidad!: string;

  @ApiProperty({ type: String, nullable: true })
  titulo!: string | null;

  /** El costo y quién lo arregló solo salen en los datos de quien arrienda. */
  @ApiProperty({ type: Number, nullable: true })
  costo_centavos!: number | null;

  @ApiProperty({ type: String, nullable: true })
  lo_arreglo_nombre!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lo_arreglo_telefono!: string | null;

  @ApiProperty({
    enum: RespuestaArreglo,
    enumName: 'RespuestaArreglo',
    nullable: true,
  })
  respuesta_inquilino!: RespuestaArreglo | null;

  @ApiProperty({ type: () => [MiSeguimientoDto] })
  seguimientos!: MiSeguimientoDto[];

  /** Lo que se propuso sobre quién lo paga. */
  @ApiProperty({ type: () => [MiCobroDeArregloDto] })
  cobros!: MiCobroDeArregloDto[];

  @ApiProperty()
  descripcion!: string;

  @ApiProperty({
    enum: UrgenciaMantenimiento,
    enumName: 'UrgenciaMantenimiento',
  })
  urgencia!: UrgenciaMantenimiento;

  @ApiProperty({
    enum: EstadoSolicitudMantenimiento,
    enumName: 'EstadoSolicitudMantenimiento',
  })
  estado!: EstadoSolicitudMantenimiento;

  @ApiProperty()
  tiene_adjunto!: boolean;

  @ApiProperty()
  pedido_en!: Date;
}

export class MiNotaDeEntregaDto {
  @ApiProperty()
  texto!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  creada_en!: Date;
}

export class MiEntregaDto extends PickType(ResumenActaDto, [
  'momento',
  'version',
  'estado',
  'observacion',
  'enviada_en',
  'respondida_en',
] as const) {
  @ApiProperty({ type: () => [MiNotaDeEntregaDto] })
  notas!: MiNotaDeEntregaDto[];
}

export class MiAcuerdoDto extends PickType(AcuerdoDto, [
  'estado',
  'propuesto_por',
  'propuesto_en',
  'aceptado_en',
] as const) {
  @ApiProperty({ type: () => [CuotaDto] })
  cuotas!: CuotaDto[];
}

export class MiSoporteDto extends PickType(SoporteDto, [
  'tipo',
  'titulo',
  'fecha_documento',
  'subido_por',
  'creado_en',
  'retirado_en',
  'motivo_retiro',
] as const) {}

export class MiRespuestaDeOpinionDto {
  /** `agua`, `humedad`, `ruido`, `seguridad` y `arreglos`, del lugar; las demás, del arriendo. */
  @ApiProperty({ example: 'humedad' })
  pregunta!: string;

  @ApiProperty({
    enum: RespuestaOpinion,
    enumName: 'RespuestaOpinion',
    nullable: true,
  })
  respuesta!: RespuestaOpinion | null;
}

export class MiOpinionDto {
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  autor!: RolSolicitante;

  @ApiProperty({ type: () => [MiRespuestaDeOpinionDto] })
  respuestas!: MiRespuestaDeOpinionDto[];

  @ApiProperty()
  enviada_en!: Date;

  @ApiProperty({ type: Date, nullable: true })
  publicada_en!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  retirada_en!: Date | null;

  /** Lo que respondió quien arrienda a la opinión del lugar. */
  @ApiProperty({ type: String, nullable: true })
  respuesta_de_quien_arrienda!: string | null;
}

export class MiPagoEnLineaDto {
  @ApiProperty({ enum: ConceptoPago, enumName: 'ConceptoPago' })
  concepto!: ConceptoPago;

  /** Solo si era un mes. */
  @ApiProperty({ type: String, nullable: true, example: '2026-12' })
  mes!: string | null;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty({ enum: EstadoIntentoPago, enumName: 'EstadoIntentoPago' })
  estado!: EstadoIntentoPago;

  @ApiProperty()
  creado_en!: Date;

  /** Se aprobó o se devolvió y no se pudo aplicar a la cuenta. */
  @ApiProperty()
  por_aclarar!: boolean;
}

export class MiContratoDto {
  @ApiProperty()
  unidad!: string;

  @ApiProperty()
  direccion!: string;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty()
  arrendador!: string;

  /** Como quedó escrita en el contrato, que puede no ser igual a la de la cuenta. */
  @ApiProperty({ type: () => PersonaDelContratoDto })
  inquilino!: PersonaDelContratoDto;

  @ApiProperty()
  canon_centavos!: number;

  @ApiProperty({ type: Number, nullable: true })
  deposito_centavos!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  saldo_anterior_centavos!: number | null;

  @ApiProperty()
  dia_pago!: number;

  @ApiProperty()
  forma_pago!: string;

  @ApiProperty({ example: '2026-01-15' })
  fecha_inicio!: string;

  @ApiProperty({ example: '2027-01-14' })
  fecha_fin!: string;

  @ApiProperty({ type: Date, nullable: true })
  vinculado_en!: Date | null;

  /** Solo quien arrienda: lo que escribió para que le paguen. */
  @ApiProperty({ type: String, nullable: true })
  datos_para_pagar!: string | null;

  /** Solo quien arrienda. */
  @ApiProperty({ type: String, nullable: true })
  fiador_o_poliza!: string | null;

  @ApiProperty({ type: String, nullable: true })
  motivo_de_terminacion!: string | null;

  @ApiProperty({ type: String, nullable: true })
  motivo_de_no_renovar!: string | null;

  /** Tipo y versión de cada PDF o página guardada. */
  @ApiProperty({ type: [String], example: ['CONTRATO_ORIGINAL v1'] })
  documentos!: string[];

  /** Zona y momento de cada foto de entrega o devolución. */
  @ApiProperty({ type: [String], example: ['Cocina (ENTREGA)'] })
  fotos_del_lugar!: string[];

  /** Las entregas y devoluciones que se enviaron, con sus notas. */
  @ApiProperty({ type: () => [MiEntregaDto] })
  entregas!: MiEntregaDto[];

  /** Los acuerdos para pagar por cuotas, también los que no se aceptaron. */
  @ApiProperty({ type: () => [MiAcuerdoDto] })
  acuerdos_de_pago!: MiAcuerdoDto[];

  /** Los papeles que se guardaron con el arriendo, también los retirados. */
  @ApiProperty({ type: () => [MiSoporteDto] })
  soportes!: MiSoporteDto[];

  @ApiProperty({ type: () => [MiPagoDto] })
  pagos!: MiPagoDto[];

  @ApiProperty({ type: () => [MiPazYSalvoDto] })
  paz_y_salvos!: MiPazYSalvoDto[];

  @ApiProperty({ type: () => [MiVersionDto] })
  versiones_de_desacuerdos!: MiVersionDto[];

  /** La tuya, y la de la otra parte cuando ya salió. */
  @ApiProperty({ type: () => [MiOpinionDto] })
  opiniones!: MiOpinionDto[];

  /** Los pagos de prueba que se empezaron en línea. */
  @ApiProperty({ type: () => [MiPagoEnLineaDto] })
  pagos_en_linea!: MiPagoEnLineaDto[];

  @ApiProperty({ type: () => [MiFacturaServicioDto] })
  facturas_de_servicios!: MiFacturaServicioDto[];

  @ApiProperty({ type: () => [MiParteDeReciboDto] })
  partes_de_recibos!: MiParteDeReciboDto[];

  @ApiProperty({ type: () => [MiReclamoDto] })
  reclamos_de_recibos!: MiReclamoDto[];
}

export class MiCambioDto {
  @ApiProperty({ enum: TipoHecho, enumName: 'TipoHecho' })
  tipo!: TipoHecho;

  @ApiProperty()
  ocurrido_en!: Date;
}

export class MiAvisoDto {
  @ApiProperty()
  mensaje!: string;

  @ApiProperty()
  creado_en!: Date;
}

export class MiPagoPropioDto extends PickType(PagoPropioDto, [
  'mes',
  'valor_centavos',
  'fecha',
  'medio',
  'nota',
  'con_foto',
  'anulado_en',
] as const) {}

export class MiFotoPropiaDto extends PickType(FotoPropiaDto, [
  'espacio',
  'subida_en',
] as const) {}

export class MiDanoPropioDto extends PickType(DanoPropioDto, [
  'que_paso',
  'avisado_el',
  'avisado_como',
  'arreglado_el',
  'creado_en',
] as const) {
  @ApiProperty()
  fotos!: number;
}

export class MiInvitacionDto extends PickType(InvitacionArriendoDto, [
  'estado',
  'con_fotos',
  'con_danos',
  'creado_en',
  'respondida_en',
  'tomada_en',
] as const) {}

export class MiArriendoPropioDto extends PickType(MiArriendoResumenDto, [
  'lugar',
  'nombre_arrendador',
  'valor_centavos',
  'dia_pago',
  'desde',
  'estado',
  'creado_en',
  'terminado_en',
] as const) {
  @ApiProperty({ type: () => [MiPagoPropioDto] })
  pagos!: MiPagoPropioDto[];

  @ApiProperty({ type: () => [MiDanoPropioDto] })
  danos!: MiDanoPropioDto[];

  @ApiProperty({ type: () => [MiFotoPropiaDto] })
  fotos!: MiFotoPropiaDto[];

  @ApiProperty({ type: () => [MiInvitacionDto] })
  invitaciones!: MiInvitacionDto[];
}

export class MiInvitacionTomadaDto extends PickType(InvitacionTomadaDto, [
  'estado',
  'lugar',
  'tomada_en',
  'resuelta_en',
] as const) {}

// ---- El portal (BK3 H8) ----

/** El código con el que se ve un anuncio. */
const CODIGO = { example: 'K7M2QX9A' } as const;

export class MiAnuncioDto {
  @ApiProperty(CODIGO)
  codigo!: string;

  @ApiProperty()
  unidad!: string;

  /** Lo que escribiste, si escribiste algo. */
  @ApiProperty({ type: String, nullable: true })
  titulo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  descripcion!: string | null;

  @ApiProperty({ enum: EstadoAnuncio, enumName: 'EstadoAnuncio' })
  estado!: EstadoAnuncio;

  @ApiProperty()
  publicado_en!: Date;

  /** La última vez que dijiste que seguía libre. */
  @ApiProperty()
  confirmado_en!: Date;

  @ApiProperty({ type: Date, nullable: true })
  cerrado_en!: Date | null;

  @ApiProperty({
    enum: MotivoCierreAnuncio,
    enumName: 'MotivoCierreAnuncio',
    nullable: true,
  })
  motivo_cierre!: MotivoCierreAnuncio | null;

  /** Tu versión, si el anuncio estuvo en revisión y la contaste. */
  @ApiProperty({ type: String, nullable: true })
  explicacion!: string | null;
}

export class MiAnuncioGuardadoDto {
  @ApiProperty(CODIGO)
  codigo!: string;

  @ApiProperty()
  guardado_en!: Date;
}

export class MiAnuncioAvisadoDto {
  @ApiProperty(CODIGO)
  codigo!: string;

  @ApiProperty()
  avisado_en!: Date;
}

export class MiBusquedaDto extends PickType(BusquedaGuardadaDto, [
  'filtros',
  'frecuencia',
  'activa',
  'creado_en',
] as const) {
  @ApiProperty({ type: () => [MiAnuncioAvisadoDto] })
  anuncios_avisados!: MiAnuncioAvisadoDto[];
}

export class MiMensajeDto {
  @ApiProperty()
  texto!: string;

  @ApiProperty()
  creado_en!: Date;
}

export class MiVisitaDto {
  @ApiProperty({ enum: EstadoVisita, enumName: 'EstadoVisita' })
  estado!: EstadoVisita;

  @ApiProperty()
  propuesta_en!: Date;

  @ApiProperty({ type: [Date] })
  horarios!: Date[];

  @ApiProperty({ type: Date, nullable: true })
  escogido!: Date | null;

  /** Solo de una visita confirmada. */
  @ApiProperty({ type: String, nullable: true })
  direccion!: string | null;

  /** Quién recibe. Solo quien arrienda, que fue quien lo escribió. */
  @ApiProperty({ type: String, nullable: true })
  recibe!: string | null;
}

export class MiConversacionDto {
  /** El del anuncio. */
  @ApiProperty(CODIGO)
  codigo!: string;

  @ApiProperty({ enum: EstadoConversacion, enumName: 'EstadoConversacion' })
  estado!: EstadoConversacion;

  @ApiProperty({
    enum: MotivoCierreConversacion,
    enumName: 'MotivoCierreConversacion',
    nullable: true,
  })
  motivo_cierre!: MotivoCierreConversacion | null;

  @ApiProperty()
  creado_en!: Date;

  @ApiProperty({ type: Date, nullable: true })
  cerrada_en!: Date | null;

  @ApiProperty()
  termino_en_contrato!: boolean;

  /** Lo que contaste al preguntar. Null para quien arrienda: es de la otra persona. */
  @ApiProperty({ type: () => PresentacionDto, nullable: true })
  presentacion!: PresentacionDto | null;

  @ApiProperty({ type: Date, nullable: true })
  compartiste_whatsapp_en!: Date | null;

  /** Los que escribiste tú. */
  @ApiProperty({ type: () => [MiMensajeDto] })
  mensajes!: MiMensajeDto[];

  /** Lo que escribió la otra persona es suyo: aquí solo va cuántos. */
  @ApiProperty()
  mensajes_de_la_otra_persona!: number;

  @ApiProperty({ type: () => [MiVisitaDto] })
  visitas!: MiVisitaDto[];
}

export class MiReporteHechoDto extends PickType(ReporteHechoDto, [
  'motivo',
  'texto',
  'creado_en',
] as const) {
  @ApiProperty(CODIGO)
  codigo!: string;
}

export class MiBloqueoDto {
  @ApiProperty({ example: 'Hermenegildo' })
  nombre!: string;

  @ApiProperty()
  desde!: Date;
}

export class MiGastoDto {
  @ApiProperty()
  direccion!: string;

  /** Nula si es de todo el inmueble. */
  @ApiProperty({ type: String, nullable: true })
  unidad!: string | null;

  @ApiProperty({ enum: CategoriaGasto, enumName: 'CategoriaGasto' })
  categoria!: CategoriaGasto;

  @ApiProperty()
  en_que!: string;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty({ example: '2026-12-05' })
  dia!: string;

  @ApiProperty()
  tiene_archivo!: boolean;

  @ApiProperty({ type: Date, nullable: true })
  anulado_en!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  motivo_anulacion!: string | null;
}

export class MiAyudanteDto {
  /** Cómo le dice el dueño a quien ayuda. Nulo si alguna de las dos cuentas se cerró. */
  @ApiProperty({ type: String, nullable: true })
  nombre!: string | null;

  @ApiProperty({
    enum: PermisoAyudante,
    enumName: 'PermisoAyudante',
    isArray: true,
  })
  permisos!: PermisoAyudante[];

  @ApiProperty()
  creado_en!: Date;

  @ApiProperty({ type: Date, nullable: true })
  aceptado_en!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  quitado_en!: Date | null;
}

export class AQuienAyudoDto extends MiAyudanteDto {
  @ApiProperty()
  dueno!: string;
}

export class MiHistorialCompartidoDto {
  /** El código del anuncio de esa conversación. */
  @ApiProperty({ example: 'GV2EN5RN' })
  codigo!: string;

  @ApiProperty()
  desde!: Date;

  @ApiProperty()
  hasta!: Date;

  @ApiProperty({ type: Date, nullable: true })
  quitado_en!: Date | null;

  /** Cuántos arriendos escogió. */
  @ApiProperty()
  arriendos!: number;

  /** La versión del texto que aceptó. */
  @ApiProperty()
  version_texto!: string;
}

export class MisDatosDto {
  @ApiProperty()
  generado_en!: Date;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  rol!: RolSolicitante;

  @ApiProperty({ type: () => MiCuentaDto })
  cuenta!: MiCuentaDto;

  @ApiProperty({ type: () => [MiAceptacionDto] })
  politica_aceptada!: MiAceptacionDto[];

  /** Solo quien arrienda; vacío para quien vive en arriendo. */
  @ApiProperty({ type: () => [MiInmuebleDto] })
  inmuebles!: MiInmuebleDto[];

  @ApiProperty({ type: () => [MiContratoDto] })
  contratos!: MiContratoDto[];

  @ApiProperty({ type: () => [MiArregloDto] })
  arreglos!: MiArregloDto[];

  /** Lo que anota por su cuenta quien vive en arriendo. Vacío para quien arrienda. */
  @ApiProperty({ type: () => [MiArriendoPropioDto] })
  mi_arriendo!: MiArriendoPropioDto[];

  /** Las invitaciones que tomó quien arrienda. Vacío para quien vive en arriendo. */
  @ApiProperty({ type: () => [MiInvitacionTomadaDto] })
  invitaciones_tomadas!: MiInvitacionTomadaDto[];

  /** Los que publicó quien arrienda. */
  @ApiProperty({ type: () => [MiAnuncioDto] })
  anuncios!: MiAnuncioDto[];

  /** Los anuncios que guardó quien busca. */
  @ApiProperty({ type: () => [MiAnuncioGuardadoDto] })
  guardados!: MiAnuncioGuardadoDto[];

  /** Lo que pidió que le avisen a quien busca. */
  @ApiProperty({ type: () => [MiBusquedaDto] })
  busquedas!: MiBusquedaDto[];

  /** Las de los anuncios, con lo que escribió y sus visitas. */
  @ApiProperty({ type: () => [MiConversacionDto] })
  conversaciones!: MiConversacionDto[];

  /** Los anuncios que reportó quien busca. */
  @ApiProperty({ type: () => [MiReporteHechoDto] })
  reportes_que_hiciste!: MiReporteHechoDto[];

  /** Solo quien arrienda: lo que anotó que gastó. */
  @ApiProperty({ type: () => [MiGastoDto] })
  gastos!: MiGastoDto[];

  /** Solo quien arrienda: a quién le dejó ayudar. */
  @ApiProperty({ type: () => [MiAyudanteDto] })
  quienes_te_ayudan!: MiAyudanteDto[];

  /** Solo quien arrienda: a quién le ayuda con esta cuenta. */
  @ApiProperty({ type: () => [AQuienAyudoDto] })
  a_quien_ayudas!: AQuienAyudoDto[];

  /** Solo quien busca: a quién le mostró su historial y hasta cuándo. */
  @ApiProperty({ type: () => [MiHistorialCompartidoDto] })
  historiales_compartidos!: MiHistorialCompartidoDto[];

  /** A quién bloqueó esta cuenta. Nunca dice si alguien la bloqueó. */
  @ApiProperty({ type: () => [MiBloqueoDto] })
  bloqueos!: MiBloqueoDto[];

  @ApiProperty({ type: () => [MiAvisoDto] })
  avisos!: MiAvisoDto[];

  /** En cuántos celulares recibe avisos. */
  @ApiProperty()
  celulares_con_avisos!: number;

  /** Los grupos de avisos que apagó. */
  @ApiProperty({ enum: GrupoAviso, enumName: 'GrupoAviso', isArray: true })
  avisos_apagados!: GrupoAviso[];

  /** Lo que hizo esta cuenta, según el registro de cambios. */
  @ApiProperty({ type: () => [MiCambioDto] })
  cambios_que_hiciste!: MiCambioDto[];

  /** Cuántas veces usó la inteligencia artificial. Lo que escribió no se guarda. */
  @ApiProperty()
  usos_de_ia!: number;
}
