import { ApiProperty } from '@nestjs/swagger';
import {
  EstadoContrato,
  Momento,
  OrigenContrato,
  RolSolicitante,
  TipoDocumentoContrato,
  TipoUnidad,
} from '@prisma/client';
import { SaldoAnteriorDto } from '../../common/dto-saldo-anterior';

// Respuesta de `GET /inquilino/contratos/:id` (y del alias obsoleto `GET /inquilino/mi-contrato`). Las
// clases solo DESCRIBEN lo que ya devuelve `InquilinoPanelService.obtenerContrato`: no cambian nada.
// Los decoradores van explícitos para que el esquema salga igual con o sin el plugin de Swagger.

/** El arrendador del contrato, visto por su inquilino: solo estos tres campos. */
export class ArrendadorDeContratoDto {
  @ApiProperty({ example: 'Marta Ríos' })
  nombre!: string;

  @ApiProperty({ example: '3001234567' })
  telefono!: string;

  /**
   * Llave Bre-B para pagarle. Solo cuando el recaudo es visible (contrato ACTIVO o cerrado con deuda
   * vencida); si no, null. También es null si el arrendador no la ha guardado.
   */
  @ApiProperty({ type: String, nullable: true, example: '3001234567' })
  llave_breb!: string | null;
}

export class UnidadDeContratoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Apto 402' })
  nombre!: string;

  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad' })
  tipo!: TipoUnidad;

  /** URL firmada y temporal de la foto; null si la unidad no tiene o el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_principal_url!: string | null;
}

export class DocumentoDeContratoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    enum: TipoDocumentoContrato,
    enumName: 'TipoDocumentoContrato',
  })
  tipo!: TipoDocumentoContrato;

  @ApiProperty()
  version!: number;

  /** Nulo solo en documentos heredados (anteriores a B0.3-B). */
  @ApiProperty({ type: String, nullable: true })
  hash_sha256!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  generado_en!: Date;

  /** URL firmada (caduca), o null si el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  url_firmada!: string | null;
}

export class IncrementoDeContratoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  contrato_id!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_aplicacion!: Date;

  @ApiProperty()
  canon_anterior_centavos!: number;

  @ApiProperty()
  canon_nuevo_centavos!: number;

  /** Decimal: llega como texto. */
  @ApiProperty({ type: String, example: '5.1' })
  porcentaje_ipc_aplicado!: string;

  @ApiProperty({ type: Number, nullable: true })
  ipc_referencia_anio!: number | null;

  /** Decimal: llega como texto. */
  @ApiProperty({ type: String, nullable: true })
  ipc_referencia_porcentaje!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;
}

export class TerminacionDeContratoDto {
  @ApiProperty({ enum: ['NINGUNA', 'SOLICITADA', 'CONFIRMADA'] })
  estado!: 'NINGUNA' | 'SOLICITADA' | 'CONFIRMADA';

  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  solicitada_por!: RolSolicitante | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  solicitada_en!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  motivo!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  fecha_efectiva!: Date | null;

  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  confirmada_por!: RolSolicitante | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmada_en!: Date | null;

  /** El servidor decide: la app no lo deduce. */
  @ApiProperty()
  puede_confirmar!: boolean;

  @ApiProperty()
  puede_cancelar!: boolean;
}

export class AvisoNoRenovacionDeContratoDto {
  @ApiProperty({ enum: ['NINGUNO', 'DADO'] })
  estado!: 'NINGUNO' | 'DADO';

  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  dado_por!: RolSolicitante | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dado_en!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  motivo!: string | null;

  @ApiProperty()
  puede_dar!: boolean;

  @ApiProperty()
  puede_cancelar!: boolean;
}

export class FotoInventarioDeContratoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  contrato_id!: string;

  @ApiProperty()
  unidad_id!: string;

  @ApiProperty({ enum: Momento, enumName: 'Momento' })
  momento!: Momento;

  @ApiProperty()
  zona!: string;

  /** Quién la subió. Las de quien vive ahí se agregan al responder una entrega. */
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  subida_por!: RolSolicitante;

  /** Solo en las de quien vive ahí: el acta en que la agregó. */
  @ApiProperty({ type: String, nullable: true })
  acta_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  /** URL firmada (caduca), o null si el archivo no está disponible. Nunca la ruta interna. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;
}

/** Detalle de un contrato del inquilino. */
export class ContratoInquilinoRespuestaDto {
  @ApiProperty()
  contratoId!: string;

  /** El id de la unidad (para crear solicitudes de mantenimiento), su nombre, su tipo y su foto. */
  @ApiProperty({ type: () => UnidadDeContratoDto })
  unidad!: UnidadDeContratoDto;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;

  @ApiProperty()
  programado!: boolean;

  @ApiProperty()
  canon_centavos!: number;

  /** YA_EXISTIA: el arriendo es anterior a RentCheck. */
  @ApiProperty({ enum: OrigenContrato, enumName: 'OrigenContrato' })
  origen!: OrigenContrato;

  /** Desde qué mes se llevan las cuentas aquí; null: desde el inicio del contrato. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cuentas_desde!: Date | null;

  /** Lo que se debía antes de llevar las cuentas aquí; null si no hay. */
  @ApiProperty({ type: () => SaldoAnteriorDto, nullable: true })
  saldo_anterior!: SaldoAnteriorDto | null;

  @ApiProperty()
  dia_pago!: number;

  @ApiProperty()
  forma_pago!: string;

  @ApiProperty({ type: Number, nullable: true })
  deposito_centavos!: number | null;

  /**
   * Datos de recaudo (texto libre del arrendador). Regla 11 ampliada en P1-B1: solo con el contrato
   * ACTIVO o, ya cerrado (VENCIDO o TERMINADO_ANTICIPADAMENTE), mientras quede al menos un período
   * vencido sin pagar; en cualquier otro caso, null.
   */
  @ApiProperty({ type: String, nullable: true })
  datos_recaudo!: string | null;

  /** Con quién tiene el contrato: nombre, teléfono y, si el recaudo es visible, su llave Bre-B. */
  @ApiProperty({ type: () => ArrendadorDeContratoDto })
  arrendador!: ArrendadorDeContratoDto;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_inicio!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  fecha_fin!: Date;

  /** OBSOLETO: usa `documentos`. URL firmada o null si el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  pdf_contrato_url!: string | null;

  @ApiProperty({ type: () => [DocumentoDeContratoDto] })
  documentos!: DocumentoDeContratoDto[];

  @ApiProperty({ type: () => [IncrementoDeContratoDto] })
  incrementos_ipc!: IncrementoDeContratoDto[];

  @ApiProperty({ type: () => TerminacionDeContratoDto })
  terminacion_anticipada!: TerminacionDeContratoDto;

  @ApiProperty({ type: () => AvisoNoRenovacionDeContratoDto })
  aviso_no_renovacion!: AvisoNoRenovacionDeContratoDto;

  @ApiProperty({ type: () => [FotoInventarioDeContratoDto] })
  fotos_entrega!: FotoInventarioDeContratoDto[];

  @ApiProperty({ type: () => [FotoInventarioDeContratoDto] })
  fotos_devolucion!: FotoInventarioDeContratoDto[];
}
