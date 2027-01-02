import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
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
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { RolSolicitante } from '@prisma/client';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { PermiteAyudante } from '../../ayudante/permite-ayudante';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import { interceptorArchivo } from '../../common/interceptor-archivo';
import { TAMANO_MAXIMO_COMPROBANTE } from '../../common/limites-archivo.constants';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe';
import { interceptorContenidoArchivo } from '../../common/validar-contenido-archivo';
import { ClaveIdempotencia } from '../../idempotencia/clave-idempotencia.decorator';
import { AnotarPagoDto } from '../dto/anotar-pago.dto';
import {
  CONFLICTOS_POR_CONCEPTO,
  INVALIDOS_POR_CONCEPTO,
} from '../dto/concepto-de-pago';
import { AnularPagoDto } from '../dto/anular-pago.dto';
import { PagoRespuestaDto } from '../dto/pago-respuesta.dto';
import { PagoAnotadoService } from '../pago-anotado.service';
import {
  ConfirmarVariosDto,
  MAXIMO_TEXTO_VERSION,
  PagoRespondidoDto,
  ResolverComoArrendadorDto,
  ResolverComoInquilinoDto,
  ResponderPagoDto,
  TextoDesacuerdoDto,
} from './dto';
import { PagoDesacuerdoService } from './pago-desacuerdo.service';

const NO_ES_DEL_ARRENDADOR =
  'El pago no existe o no pertenece al arrendador autenticado.';
const NO_ES_DEL_INQUILINO =
  'El pago no existe, es de otra persona, o su contrato no está vinculado o está cancelado (la misma respuesta para todos).';
const SIN_DESACUERDO =
  'SIN_DESACUERDO_ABIERTO: el pago no tiene un desacuerdo abierto (o se acaba de cerrar).';

const FOTOS = ['image/jpeg', 'image/png'];

/** Foto opcional de una versión: las mismas reglas de toda subida. */
export const conFotoOpcional = () =>
  UseInterceptors(
    interceptorArchivo('foto', {
      storage: memoryStorage(),
      fileFilter: (_req, file, callback) =>
        FOTOS.includes(file.mimetype)
          ? callback(null, true)
          : callback(
              new UnsupportedMediaTypeException(
                'Tipo de archivo no permitido. Solo se aceptan fotos JPEG o PNG.',
              ),
              false,
            ),
      limits: { fileSize: TAMANO_MAXIMO_COMPROBANTE },
    }),
    interceptorContenidoArchivo(FOTOS),
  );

export const CUERPO_VERSION = {
  schema: {
    type: 'object',
    properties: {
      texto: { type: 'string', maxLength: MAXIMO_TEXTO_VERSION },
      foto: {
        type: 'string',
        format: 'binary',
        description: 'Foto JPEG o PNG de hasta 10 MB.',
      },
    },
  },
};

/** Lo que el arrendador anota de un pago que ya recibió. */
@ApiTags('Pagos')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class PagoAnotadoController {
  constructor(private readonly anotados: PagoAnotadoService) {}

  @PermiteAyudante('PAGOS')
  @Post(':id/pagos')
  @ApiOperation({
    summary: 'Anotar un pago que ya se recibió (arrendador)',
    description:
      'Cualquier medio, tenga o no el inquilino la app. El pago nace APROBADO, emite su recibo y avisa al inquilino si está vinculado. Usa el mismo cálculo de mes y las mismas reglas de contrato que `POST /pagos`.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). La misma clave con el mismo contenido devuelve el mismo pago con `Idempotent-Replayed: true`.',
  })
  @ApiCreatedResponse({
    type: PagoRespuestaDto,
    description: 'El pago anotado.',
  })
  @ApiBadRequestResponse({
    description: `VALIDACION (también una fecha futura), FECHA_REPORTADA_ANTERIOR_A_INICIO, PERIODO_INVALIDO, ${INVALIDOS_POR_CONCEPTO} o IDEMPOTENCY_KEY_INVALIDA.`,
  })
  @ApiNotFoundResponse({
    description: 'El contrato no existe o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      CONFLICTOS_POR_CONCEPTO +
      '. Además: PAGO_POR_REVISAR (el mes tiene un reporte sin resolver; `detalles.pago_id`), POSIBLE_PAGO_DUPLICADO (ya hay uno aprobado del mismo mes y valor o, si no se dijo el mes, del mismo día y valor; `detalles.pago_id`; se repite con `confirmar_duplicado: true`), PERIODO_YA_PAGADO, SIN_PERIODOS_PENDIENTES, CONTRATO_NO_ACTIVO, PAGO_EN_LINEA_EN_CURSO (se está pagando en línea) o SOLICITUD_EN_PROCESO.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'IDEMPOTENCY_KEY_REUTILIZADA: la clave ya se usó con un contenido distinto.',
  })
  async anotar(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: AnotarPagoDto,
    @ArrendadorActual() arrendadorId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    const { pago, reproducido } = await this.anotados.anotar(
      id,
      arrendadorId,
      dto,
      clave,
    );
    if (reproducido) {
      respuesta.setHeader('Idempotent-Replayed', 'true');
    }
    return pago;
  }
}

@ApiTags('Pagos')
@Controller('pagos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class PagoDesacuerdoController {
  constructor(private readonly desacuerdos: PagoDesacuerdoService) {}

  @Post(':id/anular')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Anular un pago aprobado (arrendador)',
    description:
      'El pago deja de sumar en la cuenta y en los ingresos. Su recibo queda marcado como anulado: no se borra ni se vuelve a generar. El inquilino recibe el aviso y puede decir que no está de acuerdo.',
  })
  @ApiOkResponse({ type: PagoRespuestaDto, description: 'El pago anulado.' })
  @ApiBadRequestResponse({
    description:
      'VALIDACION o MENSAJE_REQUERIDO (motivo OTRO sin mensaje, de hasta 200 caracteres).',
  })
  @ApiNotFoundResponse({ description: NO_ES_DEL_ARRENDADOR })
  @ApiConflictResponse({
    description:
      'PAGO_NO_APROBADO (solo se anula un pago aprobado) o PAGO_CUBIERTO_POR_PAZ_Y_SALVO (hay un paz y salvo vigente posterior al pago).',
  })
  anular(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: AnularPagoDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.desacuerdos.anular(id, arrendadorId, dto);
  }

  @Post(':id/desacuerdo/versiones')
  @conFotoOpcional()
  @ApiConsumes('multipart/form-data')
  @ApiBody(CUERPO_VERSION)
  @ApiOperation({
    summary: 'Contar algo más en un desacuerdo abierto (arrendador)',
    description:
      'Texto (hasta 500 caracteres), foto o los dos. Solo se agrega: lo ya contado no se cambia ni se borra.',
  })
  @ApiCreatedResponse({ type: PagoRespuestaDto })
  @ApiBadRequestResponse({
    description: 'VERSION_VACIA (ni texto ni foto) o VALIDACION.',
  })
  @ApiNotFoundResponse({ description: NO_ES_DEL_ARRENDADOR })
  @ApiConflictResponse({ description: SIN_DESACUERDO })
  @ApiPayloadTooLargeResponse({ description: 'CARGA_DEMASIADO_GRANDE.' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'No es una foto JPEG o PNG (o ARCHIVO_CONTENIDO_INVALIDO).',
  })
  agregarVersion(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: TextoDesacuerdoDto,
    @UploadedFile() foto: Express.Multer.File | undefined,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.desacuerdos.agregarVersion(
      id,
      { rol: RolSolicitante.ARRENDADOR, id: arrendadorId },
      dto.texto,
      foto,
    );
  }

  @Post(':id/desacuerdo/resolver')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cerrar un desacuerdo cediendo (arrendador)',
    description:
      'SI_LO_RECIBI: el efectivo que dijo no haber recibido pasa a aprobado y sale el recibo. Si el inquilino dice que un pago anotado no fue así, el arrendador lo cierra anulando el pago.',
  })
  @ApiOkResponse({ type: PagoRespuestaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_ES_DEL_ARRENDADOR })
  @ApiConflictResponse({
    description: `${SIN_DESACUERDO} RESOLUCION_NO_CORRESPONDE: ese desacuerdo no se cierra así o le toca ceder a la otra parte.`,
  })
  resolver(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: ResolverComoArrendadorDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.desacuerdos.resolver(
      id,
      { rol: RolSolicitante.ARRENDADOR, id: arrendadorId },
      dto.resolucion,
    );
  }
}

@ApiTags('Pagos')
@Controller('inquilino/contratos/:id/pagos')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class ConfirmarPagosController {
  constructor(private readonly desacuerdos: PagoDesacuerdoService) {}

  @Post('responder-varios')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Confirmar varios pagos que anotó el arrendador (inquilino)',
    description:
      'Cada uno se responde por aparte y devuelve cómo quedó. Solo sirve para confirmar: decir que un pago no fue así va de a uno.',
  })
  @ApiOkResponse({ type: PagoRespondidoDto, isArray: true })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: 'El contrato no existe o no es tuyo.' })
  confirmarVarios(
    @Param('id', ParseIdPipe) contratoId: string,
    @Body() { pago_ids }: ConfirmarVariosDto,
    @InquilinoActual() inquilinoId: string,
  ): Promise<PagoRespondidoDto[]> {
    return this.desacuerdos.confirmarVarios(contratoId, pago_ids, inquilinoId);
  }
}

@ApiTags('Pagos')
@Controller('inquilino/pagos')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class PagoDesacuerdoInquilinoController {
  constructor(private readonly desacuerdos: PagoDesacuerdoService) {}

  @Post(':id/respuesta')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Decir si un pago que anotó el arrendador está bien (inquilino)',
    description:
      'Solo para pagos aprobados que anotó el arrendador, una vez. NO_FUE_ASI abre un desacuerdo; el pago sigue aprobado y la cuenta no cambia.',
  })
  @ApiOkResponse({ type: PagoRespuestaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  @ApiConflictResponse({
    description:
      'PAGO_NO_ADMITE_RESPUESTA (no lo anotó el arrendador o ya no está aprobado) o PAGO_YA_RESPONDIDO.',
  })
  responder(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: ResponderPagoDto,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.desacuerdos.responder(id, inquilinoId, dto);
  }

  @Post(':id/desacuerdo')
  @ApiOperation({
    summary: 'No estar de acuerdo con que se haya anulado un pago (inquilino)',
    description: 'Abre un desacuerdo. El pago sigue anulado.',
  })
  @ApiCreatedResponse({ type: PagoRespuestaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  @ApiConflictResponse({
    description:
      'PAGO_NO_ADMITE_DESACUERDO (el pago no está anulado) o DESACUERDO_YA_ABIERTO.',
  })
  abrir(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: TextoDesacuerdoDto,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.desacuerdos.abrirPorAnulacion(id, inquilinoId, dto.texto);
  }

  @Post(':id/desacuerdo/versiones')
  @conFotoOpcional()
  @ApiConsumes('multipart/form-data')
  @ApiBody(CUERPO_VERSION)
  @ApiOperation({
    summary: 'Contar algo más en un desacuerdo abierto (inquilino)',
    description:
      'Texto (hasta 500 caracteres), foto o los dos. Solo se agrega: lo ya contado no se cambia ni se borra.',
  })
  @ApiCreatedResponse({ type: PagoRespuestaDto })
  @ApiBadRequestResponse({
    description: 'VERSION_VACIA (ni texto ni foto) o VALIDACION.',
  })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  @ApiConflictResponse({ description: SIN_DESACUERDO })
  @ApiPayloadTooLargeResponse({ description: 'CARGA_DEMASIADO_GRANDE.' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'No es una foto JPEG o PNG (o ARCHIVO_CONTENIDO_INVALIDO).',
  })
  agregarVersion(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: TextoDesacuerdoDto,
    @UploadedFile() foto: Express.Multer.File | undefined,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.desacuerdos.agregarVersion(
      id,
      { rol: RolSolicitante.INQUILINO, id: inquilinoId },
      dto.texto,
      foto,
    );
  }

  @Post(':id/desacuerdo/resolver')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cerrar un desacuerdo cediendo (inquilino)',
    description:
      'ME_EQUIVOQUE: no lo entregó y el mes sigue sin pagar. SI_FUE_ASI: el pago anotado está bien. ESTA_BIEN: acepta que el pago se haya anulado.',
  })
  @ApiOkResponse({ type: PagoRespuestaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  @ApiConflictResponse({
    description: `${SIN_DESACUERDO} RESOLUCION_NO_CORRESPONDE: ese desacuerdo no se cierra así o le toca ceder a la otra parte.`,
  })
  resolver(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: ResolverComoInquilinoDto,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.desacuerdos.resolver(
      id,
      { rol: RolSolicitante.INQUILINO, id: inquilinoId },
      dto.resolucion,
    );
  }
}
