import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { PermiteAyudante } from '../ayudante/permite-ayudante';
import { interceptorArchivo } from '../common/interceptor-archivo';
import { interceptorContenidoArchivo } from '../common/validar-contenido-archivo';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { ConceptoPago, MedioPago } from '@prisma/client';
import { MEDIOS_QUE_SE_ESCRIBEN } from '../common/medio-escrito';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import {
  TAMANO_MAXIMO_COMPROBANTE,
  TIPOS_ARCHIVO_COMPROBANTE,
} from '../common/limites-archivo.constants';
import { FiltroContratoQueryDto } from '../common/dto/filtro-contrato-query.dto';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import {
  CONFLICTOS_POR_CONCEPTO,
  INVALIDOS_POR_CONCEPTO,
  QUE_ES_COBRO,
  QUE_ES_CONCEPTO,
  QUE_ES_CUOTA,
} from './dto/concepto-de-pago';
import { CrearPagoDto } from './dto/crear-pago.dto';
import { ListarPagosQueryDto } from './dto/listar-pagos-query.dto';
import { PagoCreadoDto, PagoRespuestaDto } from './dto/pago-respuesta.dto';
import { RechazarPagoDto } from './dto/rechazar-pago.dto';
import { PagoService } from './pago.service';
import {
  MENSAJE_SOLO_FOTOS,
  MENSAJE_TIPO_NO_PERMITIDO,
  TAMANO_MAXIMO_LECTURA_COMPROBANTE,
  TIPOS_ARCHIVO_LECTURA_COMPROBANTE,
} from './lector-comprobante/constantes';
import { LeerComprobanteDto } from './lector-comprobante/dto/leer-comprobante.dto';
import { RespuestaLecturaComprobanteDto } from './lector-comprobante/dto/lectura-comprobante-respuesta.dto';
import { LectorComprobanteService } from './lector-comprobante/lector-comprobante.service';

const DESCRIPCION_CAMPOS_DE_PAGO =
  ' Cada pago trae `motivo_rechazo` y `mensaje_rechazo` (solo los RECHAZADO traen valor), `comprobante_url` firmada, `comprobante_tipo` (IMAGEN, PDF o null) y `periodo_cuenta` (canon vigente, fecha límite, monto aprobado y estado del período, o null si el cálculo no genera ese período).';

@ApiTags('Pagos')
@Controller('pagos')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class PagoController {
  constructor(
    private readonly pagoService: PagoService,
    private readonly lectorComprobante: LectorComprobanteService,
  ) {}

  @PermiteAyudante('PAGOS')
  @Get()
  @UseGuards(ArrendadorGuard)
  @ApiOperation({
    summary: 'Listar pagos del arrendador autenticado (cola de validación)',
    description:
      'Con `?contratoId=` solo los pagos de ese contrato (404 si no existe o no es suyo).',
  })
  @ApiOkResponse({
    type: PagoRespuestaDto,
    isArray: true,
    description:
      'Lista de pagos con el contrato, la unidad y el inquilino relacionados.' +
      DESCRIPCION_CAMPOS_DE_PAGO,
  })
  listar(
    @ArrendadorActual() arrendadorId: string,
    @Query() query: ListarPagosQueryDto,
  ) {
    return this.pagoService.listar(
      arrendadorId,
      query.estado,
      query.contratoId,
    );
  }

  @Get('mios')
  @UseGuards(InquilinoGuard)
  @ApiOperation({
    summary: 'Listar los pagos reportados por el inquilino autenticado',
    description:
      'Con `?contratoId=` solo los pagos de ese contrato (404 si no es suyo, no está vinculado o está cancelado).',
  })
  @ApiOkResponse({
    type: PagoRespuestaDto,
    isArray: true,
    description:
      'Lista de pagos del inquilino con sus datos de contrato.' +
      DESCRIPCION_CAMPOS_DE_PAGO,
  })
  listarMios(
    @InquilinoActual() inquilinoId: string,
    @Query() query: FiltroContratoQueryDto,
  ) {
    return this.pagoService.listarMios(inquilinoId, query.contratoId);
  }

  @PermiteAyudante('PAGOS')
  @Get(':id')
  @UseGuards(ArrendadorGuard)
  @ApiOperation({
    summary: 'Obtener el detalle de un pago por ID (arrendador)',
  })
  @ApiOkResponse({
    type: PagoRespuestaDto,
    description:
      'Detalle del pago con los datos relacionados.' +
      DESCRIPCION_CAMPOS_DE_PAGO,
  })
  @ApiNotFoundResponse({
    description: 'Pago no encontrado o no pertenece al arrendador.',
  })
  encontrarUno(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.pagoService.encontrarUno(id, arrendadorId);
  }

  @PermiteAyudante('PAGOS')
  @Patch(':id/aprobar')
  @UseGuards(ArrendadorGuard)
  @ApiOperation({ summary: 'Aprobar un pago pendiente del arrendador' })
  @ApiOkResponse({
    type: PagoRespuestaDto,
    description:
      'Pago aprobado; el estado de pago del contrato se recalcula a partir de sus períodos. `periodo_cuenta` ya refleja el estado nuevo del período.',
  })
  @ApiNotFoundResponse({
    description: 'Pago no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description: 'El pago ya fue procesado y no puede aprobarse ni rechazarse.',
  })
  aprobar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.pagoService.aprobar(id, arrendadorId);
  }

  @PermiteAyudante('PAGOS')
  @Patch(':id/rechazar')
  @UseGuards(ArrendadorGuard)
  @ApiOperation({
    summary: 'Rechazar un pago pendiente del arrendador',
    description:
      'El cuerpo es OPCIONAL: sin cuerpo el pago queda RECHAZADO sin motivo. Con `motivo` (MONTO_NO_COINCIDE, PAGO_NO_VISIBLE, COMPROBANTE_ILEGIBLE, EFECTIVO_NO_RECIBIDO u OTRO) y `mensaje` (1 a 200 caracteres tras recortar espacios) el inquilino los ve en su pago rechazado. `motivo = OTRO` exige mensaje (400 MENSAJE_REQUERIDO) y un mensaje exige motivo (400 MOTIVO_REQUERIDO). Se escriben en la misma escritura condicionada a PENDIENTE: si dos rechazos coinciden, gana uno y el otro recibe 409. EFECTIVO_NO_RECIBIDO solo aplica a un pago en efectivo (400 MOTIVO_NO_CORRESPONDE) y abre un desacuerdo con las dos versiones; el mes sigue sin pagar.',
  })
  @ApiBody({ type: RechazarPagoDto, required: false })
  @ApiOkResponse({
    type: PagoRespuestaDto,
    description:
      'Pago rechazado correctamente, con `motivo_rechazo` y `mensaje_rechazo` (null si no se indicaron). Solo los pagos RECHAZADO traen valor en esos campos. `periodo_cuenta` ya refleja el estado nuevo del período.',
  })
  @ApiBadRequestResponse({
    description:
      'VALIDACION (motivo fuera de la lista o mensaje de más de 200 caracteres), MOTIVO_REQUERIDO (mensaje sin motivo), MENSAJE_REQUERIDO (motivo OTRO sin mensaje) o MOTIVO_NO_CORRESPONDE (EFECTIVO_NO_RECIBIDO en un pago que no es en efectivo).',
  })
  @ApiNotFoundResponse({
    description: 'Pago no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description: 'El pago ya fue procesado y no puede aprobarse ni rechazarse.',
  })
  rechazar(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: RechazarPagoDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.pagoService.rechazar(id, arrendadorId, dto);
  }

  @Post('leer-comprobante')
  @HttpCode(HttpStatus.OK)
  @UseGuards(InquilinoGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(
    interceptorArchivo('comprobante', {
      storage: memoryStorage(),
      fileFilter: (_req, file, callback) => {
        if (!TIPOS_ARCHIVO_LECTURA_COMPROBANTE.includes(file.mimetype)) {
          callback(
            new UnsupportedMediaTypeException(
              file.mimetype === 'application/pdf'
                ? MENSAJE_SOLO_FOTOS
                : MENSAJE_TIPO_NO_PERMITIDO,
            ),
            false,
          );
          return;
        }
        callback(null, true);
      },
      limits: { fileSize: TAMANO_MAXIMO_LECTURA_COMPROBANTE },
    }),
    interceptorContenidoArchivo(TIPOS_ARCHIVO_LECTURA_COMPROBANTE),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Leer un comprobante de pago con IA (inquilino), sin guardar nada',
    description:
      'Antes de reportar el pago, la IA lee la foto del comprobante (monto, fecha, medio, número de aprobación y referencia) y el servidor la compara con lo que el inquilino escribió (`monto_centavos`, `fecha_reportada`, opcionales) y con lo esperado del período (saldo pendiente y referencia REF-XXXXX-XXXXX). ' +
      'La respuesta es INFORMATIVA: la IA solo lee, nunca aprueba ni rechaza un pago, y no se guarda nada (ni la imagen ni la lectura); luego se reporta con `POST /pagos`, que no cambia. ' +
      '`semaforo`: VERDE (todo coincide), AMARILLO (falta algún dato o la fecha difiere), ROJO (el monto o la referencia no coinciden) o SIN_LECTURA (no se pudo usar nada de la imagen: responde 200 igualmente y el reporte sigue manual). ' +
      'Solo fotos JPEG o PNG de hasta 6 MB (un PDF responde 415 "Adjunta una foto, no un PDF."). Si la IA no está disponible (503), alcanzó su cuota (429) o el proveedor está ocupado (429), la app sigue en modo manual. Límite: 10 lecturas por minuto.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['contratoId', 'comprobante'],
      properties: {
        contratoId: {
          type: 'string',
          format: 'uuid',
          description: 'ID del contrato vinculado del inquilino autenticado.',
        },
        periodo: {
          type: 'string',
          format: 'date',
          description:
            'Mes que cubre el pago. Opcional: sin él se usa el período no pagado más antiguo.',
        },
        monto_centavos: {
          type: 'integer',
          description:
            'Opcional: el monto que la persona ya escribió, en centavos, para compararlo con lo leído.',
        },
        fecha_reportada: {
          type: 'string',
          format: 'date',
          description:
            'Opcional: la fecha que la persona ya escribió (no futura), para compararla con la leída.',
        },
        comprobante: {
          type: 'string',
          format: 'binary',
          description: 'Foto del comprobante (JPEG o PNG, hasta 6 MB).',
        },
      },
    },
  })
  @ApiOkResponse({
    type: RespuestaLecturaComprobanteDto,
    description:
      'Lectura, lo esperado, lo reportado y el semáforo. Con `SIN_LECTURA` la lectura viene con todos los campos en null y `motivos` explica por qué.',
  })
  @ApiBadRequestResponse({
    description:
      'Datos inválidos (`contratoId` que no es un UUID, monto o fechas mal formados, fecha futura, falta el comprobante) o `PERIODO_INVALIDO`.',
  })
  @ApiNotFoundResponse({
    description:
      'Contrato no encontrado, ajeno, sin vincular o cancelado (la misma respuesta para todos).',
  })
  @ApiConflictResponse({
    description:
      'No se puede leer un pago de ese contrato: `CONTRATO_NO_ACTIVO`, `SIN_PERIODOS_PENDIENTES` o `PERIODO_YA_PAGADO`.',
  })
  @ApiPayloadTooLargeResponse({
    description: 'La foto pesa más de 6 MB (CARGA_DEMASIADO_GRANDE).',
  })
  @ApiUnsupportedMediaTypeResponse({
    description:
      'No es una foto JPEG o PNG: un PDF ("Adjunta una foto, no un PDF.") u otro tipo, o su contenido real no coincide con el tipo declarado (ARCHIVO_CONTENIDO_INVALIDO).',
  })
  @ApiResponse({
    status: 429,
    description:
      '`IA_CUOTA_AGOTADA` (límite diario de IA) o `IA_PROVEEDOR_OCUPADO` (con `detalles.reintentar_en_segundos` si el proveedor lo indicó). Sigue el reporte manual.',
  })
  @ApiResponse({
    status: 503,
    description:
      '`IA_NO_DISPONIBLE`: la IA está apagada o falló (también si el modelo no devolvió un JSON utilizable tras un reintento). Sigue el reporte manual.',
  })
  leerComprobante(
    @UploadedFile() comprobante: Express.Multer.File,
    @Body() dto: LeerComprobanteDto,
    @InquilinoActual() inquilinoId: string,
  ) {
    if (!comprobante) {
      throw new BadRequestException('El comprobante es obligatorio.');
    }
    return this.lectorComprobante.leer(inquilinoId, dto, comprobante);
  }

  @Post()
  @UseGuards(InquilinoGuard)
  @UseInterceptors(
    interceptorArchivo('comprobante', {
      storage: memoryStorage(),
      fileFilter: (_req, file, callback) => {
        if (!TIPOS_ARCHIVO_COMPROBANTE.includes(file.mimetype)) {
          callback(
            new UnsupportedMediaTypeException(
              'Tipo de archivo no permitido. Solo se aceptan imágenes JPEG, PNG o documentos PDF.',
            ),
            false,
          );
          return;
        }
        callback(null, true);
      },
      limits: { fileSize: TAMANO_MAXIMO_COMPROBANTE },
    }),
    interceptorContenidoArchivo(TIPOS_ARCHIVO_COMPROBANTE),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Registrar un pago como inquilino' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['contratoId', 'monto_centavos', 'fecha_reportada'],
      properties: {
        contratoId: {
          type: 'string',
          description: 'ID del contrato del inquilino autenticado.',
        },
        monto_centavos: {
          type: 'integer',
          description: 'Monto del pago expresado en centavos.',
        },
        fecha_reportada: {
          type: 'string',
          format: 'date',
          description: 'Fecha en la que se realizó el pago.',
        },
        periodo: {
          type: 'string',
          format: 'date',
          description:
            'Período (mes) que cubre el pago. Opcional: si no se envía, se usa el período no pagado más antiguo.',
        },
        concepto: {
          type: 'string',
          enum: Object.values(ConceptoPago),
          description: QUE_ES_CONCEPTO,
        },
        cobro_arreglo_id: {
          type: 'string',
          format: 'uuid',
          description: QUE_ES_COBRO,
        },
        cuota_id: {
          type: 'string',
          format: 'uuid',
          description: QUE_ES_CUOTA,
        },
        comprobante: {
          type: 'string',
          format: 'binary',
          description:
            'Comprobante de pago (JPEG, PNG o PDF). Obligatorio salvo con `medio: EFECTIVO`.',
        },
        medio: {
          type: 'string',
          enum: MEDIOS_QUE_SE_ESCRIBEN,
          description:
            'Cómo se pagó. Un EFECTIVO queda por confirmar: no pone el mes en revisión ni saca el contrato de mora hasta que el arrendador lo apruebe.',
        },
        entregado_por: {
          type: 'string',
          maxLength: 80,
          description: 'Quién entregó la plata, si no fue el inquilino.',
        },
        recibido_por: {
          type: 'string',
          maxLength: 80,
          description: 'Quién recibió la plata, si no fue el arrendador.',
        },
      },
    },
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). La misma clave con el mismo contenido devuelve el mismo pago con el encabezado Idempotent-Replayed: true; con distinto contenido responde 422 IDEMPOTENCY_KEY_REUTILIZADA.',
  })
  @ApiCreatedResponse({
    type: PagoCreadoDto,
    description:
      'Pago creado exitosamente (la misma respuesta, con `Idempotent-Replayed: true`, si se repite la clave con el mismo contenido). No trae el bloque `contrato`; `periodo_cuenta` ya incluye este pago (el período queda EN_REVISION, salvo con `medio: EFECTIVO`, que no lo cambia).',
  })
  @ApiBadRequestResponse({
    description: `Datos del formulario inválidos (VALIDACION), fecha_reportada anterior al inicio del contrato (FECHA_REPORTADA_ANTERIOR_A_INICIO), periodo que no corresponde a ningún período del contrato (PERIODO_INVALIDO), ${INVALIDOS_POR_CONCEPTO} o Idempotency-Key con formato inválido (IDEMPOTENCY_KEY_INVALIDA).`,
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al inquilino.',
  })
  @ApiConflictResponse({
    description: `El contrato ya no está activo y el período indicado no quedó pendiente al cierre (CONTRATO_NO_ACTIVO), no hay períodos pendientes (SIN_PERIODOS_PENDIENTES), o el período indicado ya está pagado (PERIODO_YA_PAGADO). ${CONFLICTOS_POR_CONCEPTO}. Si algo cambió al mismo tiempo: PAGO_YA_PROCESADO (el reporte anterior se resolvió mientras tanto), PAGO_EN_LINEA_EN_CURSO (eso mismo se está pagando en línea) o SOLICITUD_EN_PROCESO (la misma Idempotency-Key sigue en curso).`,
  })
  @ApiUnsupportedMediaTypeResponse({
    description:
      'El tipo de archivo del comprobante no está permitido, o su contenido real no coincide con el tipo declarado (ARCHIVO_CONTENIDO_INVALIDO).',
  })
  @ApiPayloadTooLargeResponse({
    description: 'El comprobante pesa más de 10 MB (CARGA_DEMASIADO_GRANDE).',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'La misma Idempotency-Key ya se usó con un contenido distinto (IDEMPOTENCY_KEY_REUTILIZADA).',
  })
  async crear(
    @UploadedFile() comprobante: Express.Multer.File | undefined,
    @Body() dto: CrearPagoDto,
    @InquilinoActual() inquilinoId: string,
    @ClaveIdempotencia() claveIdempotencia: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    // Solo el efectivo puede no tener foto: no hay comprobante que mostrar.
    if (!comprobante && dto.medio !== MedioPago.EFECTIVO) {
      throw new BadRequestException('El comprobante es obligatorio.');
    }

    const { pago, reproducido } = await this.pagoService.crear(
      dto,
      inquilinoId,
      comprobante,
      claveIdempotencia,
    );
    if (reproducido) {
      respuesta.setHeader('Idempotent-Replayed', 'true');
    }
    return pago;
  }
}
