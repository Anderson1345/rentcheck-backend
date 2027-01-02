import { ApiProperty } from '@nestjs/swagger';
import {
  EstadoSolicitudMantenimiento,
  FranjaVisita,
  RespuestaArreglo,
  RolSolicitante,
  type TipoDocumentoIdentidad,
  TipoSeguimientoArreglo,
  TipoUnidad,
  UrgenciaMantenimiento,
  UsoPermitido,
} from '@prisma/client';
import { QueDocumentoEs } from '../../inquilino/dto/tipo-documento.decorator';
import { CobroArregloDto } from './cobro-arreglo.dto';

// Respuestas de los endpoints de mantenimiento (B-67). Las clases solo DESCRIBEN lo que ya devuelve
// el servicio (src/solicitud-mantenimiento/solicitud-mantenimiento.service.ts: `crear`, `listarMias`,
// `encontrarUnaDelInquilino`, `listar`, `encontrarUno` y `actualizarEstado`, todos por
// `exponerUrlFirmada`): no cambian nada. Los decoradores van explícitos para que el esquema salga
// igual con o sin el plugin de Swagger.

/** Tipo del adjunto, derivado de la extensión del archivo guardado (ver `tipoDeAdjunto`). */
export type AdjuntoTipoApi = 'IMAGEN' | 'VIDEO';

/**
 * Los campos escalares de la solicitud, más el adjunto firmado y su tipo. Nunca la ruta interna del
 * archivo (`adjunto_ruta`).
 */
export class SolicitudBaseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  arrendador_id!: string;

  @ApiProperty()
  unidad_id!: string;

  @ApiProperty()
  inquilino_id!: string;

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

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  actualizado_en!: Date;

  /**
   * Cuándo quedó RESUELTO. null si no está resuelto o si se resolvió antes de que RentCheck guardara este dato
   * (no se sabe cuándo).
   */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resuelta_en!: Date | null;

  /** URL firmada del adjunto (caduca), o null si no hay archivo o falló la firma. Nunca la ruta interna. */
  @ApiProperty({ type: String, nullable: true })
  adjunto_url!: string | null;

  /**
   * Tipo del adjunto, derivado de la extensión del archivo guardado. null si no hay adjunto o si no
   * se puede saber (una solicitud antigua con otra extensión o sin ella).
   */
  @ApiProperty({
    enum: ['IMAGEN', 'VIDEO'],
    enumName: 'TipoAdjunto',
    nullable: true,
  })
  adjunto_tipo!: AdjuntoTipoApi | null;

  @ApiProperty({ type: String, nullable: true })
  titulo!: string | null;

  /** null en los arreglos anteriores a este dato. */
  @ApiProperty({ type: String, nullable: true })
  contrato_id!: string | null;

  /** De quién fue la idea. */
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  pedida_por!: RolSolicitante;

  /** Quién lo escribió. ARRENDADOR con `pedida_por` INQUILINO: dice que se lo pidieron de palabra. */
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  anotada_por!: RolSolicitante;

  /** Solo si se anotó después: el día en que se pidió (AAAA-MM-DD). */
  @ApiProperty({ type: String, format: 'date', nullable: true })
  pedida_el!: string | null;

  /** AAAA-MM-DD. */
  @ApiProperty({ type: String, format: 'date', nullable: true })
  visita_en!: string | null;

  @ApiProperty({ enum: FranjaVisita, enumName: 'FranjaVisita', nullable: true })
  visita_franja!: FranjaVisita | null;

  /** Lo último que respondió quien vive ahí. null: no ha respondido, y eso no es un sí. */
  @ApiProperty({
    enum: RespuestaArreglo,
    enumName: 'RespuestaArreglo',
    nullable: true,
  })
  respuesta_inquilino!: RespuestaArreglo | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  respondida_en!: Date | null;

  @ApiProperty()
  veces_reabierta!: number;

  /** Días entre que se pidió y quedó RESUELTO. null si no está resuelto o no se sabe. */
  @ApiProperty({ type: Number, nullable: true })
  dias_que_tomo!: number | null;
}

export class SeguimientoArregloDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  autor!: RolSolicitante;

  @ApiProperty({
    enum: TipoSeguimientoArreglo,
    enumName: 'TipoSeguimientoArreglo',
  })
  tipo!: TipoSeguimientoArreglo;

  @ApiProperty({ type: String, nullable: true })
  texto!: string | null;

  /** URL firmada, o null si no tiene archivo o no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  archivo_url!: string | null;

  @ApiProperty({
    enum: ['IMAGEN', 'PDF'],
    enumName: 'ComprobanteTipo',
    nullable: true,
  })
  archivo_tipo!: 'IMAGEN' | 'PDF' | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;
}

/** Respuesta 201 de `POST /solicitudes-mantenimiento` (y de la repetición idempotente). */
export class SolicitudCreadaDto extends SolicitudBaseDto {}

/**
 * La solicitud tal como la ve el inquilino (lista y detalle): sin unidad ni inmueble. Para saber de
 * qué unidad es, usa `unidad_id` o el filtro `?contratoId=` de la lista.
 */
export class SolicitudInquilinoDto extends SolicitudBaseDto {}

export class DetalleSolicitudInquilinoDto extends SolicitudInquilinoDto {
  /** Del más viejo al más nuevo. Las facturas de quien arrienda solo salen si propuso cobrar una parte. */
  @ApiProperty({ type: () => [SeguimientoArregloDto] })
  seguimientos!: SeguimientoArregloDto[];

  /** Propuestas sobre quién paga, del más viejo al más nuevo. */
  @ApiProperty({ type: () => [CobroArregloDto] })
  cobros!: CobroArregloDto[];

  /** Ids de las normas que tratan de arreglos en vivienda. No dicen quién debe pagar este. */
  @ApiProperty({ type: [String] })
  base_legal!: string[];
}

export class InmuebleDeSolicitudDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  direccion!: string;

  @ApiProperty()
  ciudad!: string;

  @ApiProperty({ type: Number, nullable: true })
  estrato!: number | null;

  /** null en un lugar creado al registrar un arriendo que ya existía. */
  @ApiProperty({ type: String, nullable: true })
  matricula_inmobiliaria!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;
}

export class UnidadDeSolicitudDto {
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

  @ApiProperty({ type: () => InmuebleDeSolicitudDto })
  inmueble!: InmuebleDeSolicitudDto;
}

/**
 * Nombre, cédula y teléfono de la COPIA del contrato (lo que escribió el arrendador). Si la unidad
 * ya no tiene un contrato no cancelado de esa persona, los tres van en null; nunca los del perfil.
 */
export class InquilinoDeSolicitudDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  nombre!: string | null;

  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  @QueDocumentoEs()
  tipo_documento!: TipoDocumentoIdentidad | null;

  @ApiProperty({ type: String, nullable: true })
  telefono!: string | null;
}

/** La solicitud con su unidad (e inmueble) y su inquilino: lista, detalle y cambio de estado del arrendador. */
export class SolicitudArrendadorDto extends SolicitudBaseDto {
  @ApiProperty({ type: () => UnidadDeSolicitudDto })
  unidad!: UnidadDeSolicitudDto;

  @ApiProperty({ type: () => InquilinoDeSolicitudDto })
  inquilino!: InquilinoDeSolicitudDto;

  @ApiProperty({ type: Number, nullable: true })
  costo_centavos!: number | null;

  /** De un tercero: solo sale en las respuestas de quien arrienda. */
  @ApiProperty({ type: String, nullable: true })
  lo_arreglo_nombre!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lo_arreglo_telefono!: string | null;
}

export class DetalleSolicitudArrendadorDto extends SolicitudArrendadorDto {
  /** Del más viejo al más nuevo. */
  @ApiProperty({ type: () => [SeguimientoArregloDto] })
  seguimientos!: SeguimientoArregloDto[];

  /** Propuestas sobre quién paga, del más viejo al más nuevo. */
  @ApiProperty({ type: () => [CobroArregloDto] })
  cobros!: CobroArregloDto[];

  /** Ids de las normas que tratan de arreglos en vivienda. No dicen quién debe pagar este. */
  @ApiProperty({ type: [String] })
  base_legal!: string[];
}
