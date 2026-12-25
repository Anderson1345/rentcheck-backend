import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { RolSolicitante } from '@prisma/client';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ResponderPropuestaDto } from '../common/dto-respuesta-parte';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { AnulacionPazYSalvoService } from './anulacion-paz-y-salvo.service';
import {
  EmitirPazYSalvoDto,
  VistaPreviaPazYSalvoDto,
} from './completo/completo.dto';
import { HojaEmpresaService } from './hoja-empresa.service';
import { PedirAnulacionPazYSalvoDto } from './dto/anulacion-paz-y-salvo.dto';
import { PazYSalvoRespuestaDto } from './dto/paz-y-salvo-respuesta.dto';
import { PazYSalvoService } from './paz-y-salvo.service';

const SIN_SESION = 'Falta el token, está vencido o no es del rol esperado.';
const NO_ESTA = 'El contrato o el documento no existen, o no son tuyos.';

/** Paz y salvo de cánones de un contrato: lo emite y lo lee el arrendador dueño. */
@ApiTags('Paz y salvo')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class PazYSalvoController {
  constructor(
    private readonly pazYSalvo: PazYSalvoService,
    private readonly hojas: HojaEmpresaService,
    private readonly anulaciones: AnulacionPazYSalvoService,
  ) {}

  @Get(':id/hoja-empresa/pdf')
  @ApiOperation({
    summary: 'Hoja con los datos del arriendo para la empresa de servicios',
    description:
      'Solo vivienda. Se hace al pedirla y no se guarda; lo que falte queda en blanco. No reemplaza el formato de la empresa ni la garantía.',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({ description: 'Contrato inexistente o ajeno.' })
  @ApiConflictResponse({ description: 'SOLO_VIVIENDA' })
  hojaEmpresa(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<StreamableFile> {
    return this.hojas.hacer(id, arrendadorId);
  }

  // Antes de la ruta con :documentoId, para que no se lea como un id.
  @Get(':id/paz-y-salvo/vista-previa')
  @ApiOperation({
    summary: 'Qué diría el paz y salvo completo',
    description:
      'Los tres grupos y si procede. No guarda nada; lo que dice el arrendador va en null hasta emitirlo.',
  })
  @ApiOkResponse({ type: VistaPreviaPazYSalvoDto })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({ description: 'Contrato inexistente o ajeno.' })
  vistaPrevia(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<VistaPreviaPazYSalvoDto> {
    return this.pazYSalvo.vistaPrevia(id, arrendadorId);
  }

  @Post(':id/paz-y-salvo')
  @ApiOperation({
    summary: 'Emitir el paz y salvo de cánones de un contrato (arrendador)',
    description:
      'Emite el PDF de paz y salvo con corte en el día de hoy en Bogotá (la fecha la calcula el servidor): número consecutivo propio (PS-000045), huella SHA-256 y QR a la página pública de verificación. Procede con el contrato ACTIVO, VENCIDO o TERMINADO_ANTICIPADAMENTE y sin períodos VENCIDO o PARCIAL (ni PENDIENTE con fecha límite pasada) ni EN_REVISION. Si ya hay uno vigente del mismo contrato con la misma fecha de corte, devuelve ese con 200 y no consume número; si lo crea, responde 201.',
  })
  @ApiBody({ type: EmitirPazYSalvoDto, required: false })
  @ApiBadRequestResponse({
    description: 'En COMPLETO: falta `estado_del_lugar` o `llaves_devueltas`.',
  })
  @ApiCreatedResponse({
    type: PazYSalvoRespuestaDto,
    description: 'Se emitió un paz y salvo nuevo.',
  })
  @ApiOkResponse({
    type: PazYSalvoRespuestaDto,
    description:
      'Ya existía el de hoy para este contrato: se devuelve el mismo.',
  })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description:
      'El contrato no existe o no pertenece al arrendador autenticado.',
  })
  @ApiConflictResponse({
    description:
      'PAZ_Y_SALVO_NO_PROCEDE. `detalles.motivo` es ACUERDO_VIGENTE, DEUDA_VENCIDA (con `cantidad` y `total_pendiente_centavos`), PAGO_EN_REVISION, DESACUERDO_ABIERTO, SALDO_ANTERIOR_PENDIENTE, OTROS_COBROS_PENDIENTES (con `cantidad` y `total_pendiente_centavos`), ESTADO_CONTRATO o, en COMPLETO, PARTES_SIN_DAR. PAZ_Y_SALVO_CAMBIO: algo cambió mientras se emitía el completo.',
  })
  async emitir(
    @Param('id', ParseIdPipe) id: string,
    @Body() pedido: EmitirPazYSalvoDto,
    @ArrendadorActual() arrendadorId: string,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<PazYSalvoRespuestaDto> {
    const { documento, creado } = await this.pazYSalvo.emitir(
      id,
      arrendadorId,
      pedido,
    );
    respuesta.status(creado ? 201 : 200);
    return documento;
  }

  @Post(':id/paz-y-salvo/:documentoId/pedir-anulacion')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Pedirle a quien vive ahí que acepte anular un paz y salvo',
    description:
      'Pedirlo no anula nada: el documento sigue vigente hasta que lo acepte desde su cuenta. Sirve para el de cánones y el completo.',
  })
  @ApiOkResponse({ type: PazYSalvoRespuestaDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION o MENSAJE_REQUERIDO (motivo OTRO sin mensaje).',
  })
  @ApiNotFoundResponse({ description: NO_ESTA })
  @ApiConflictResponse({
    description:
      'INQUILINO_SIN_CUENTA, ANULACION_YA_PEDIDA o PAZ_Y_SALVO_ANULADO.',
  })
  async pedirAnulacion(
    @Param('id', ParseIdPipe) contratoId: string,
    @Param('documentoId', ParseIdPipe) documentoId: string,
    @Body() dto: PedirAnulacionPazYSalvoDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<PazYSalvoRespuestaDto> {
    const quien = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    await this.anulaciones.pedir({ contratoId, documentoId, quien }, dto);
    return this.pazYSalvo.obtenerDeArrendador(
      contratoId,
      documentoId,
      arrendadorId,
    );
  }

  @Post(':id/paz-y-salvo/:documentoId/retirar-anulacion')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retirar la solicitud de anular un paz y salvo' })
  @ApiOkResponse({ type: PazYSalvoRespuestaDto })
  @ApiNotFoundResponse({ description: NO_ESTA })
  @ApiConflictResponse({ description: 'SIN_ANULACION_PEDIDA.' })
  async retirarAnulacion(
    @Param('id', ParseIdPipe) contratoId: string,
    @Param('documentoId', ParseIdPipe) documentoId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<PazYSalvoRespuestaDto> {
    const quien = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    await this.anulaciones.retirar({ contratoId, documentoId, quien });
    return this.pazYSalvo.obtenerDeArrendador(
      contratoId,
      documentoId,
      arrendadorId,
    );
  }

  @Get(':id/paz-y-salvo')
  @ApiOperation({
    summary: 'Paz y salvo emitidos de un contrato (arrendador)',
    description:
      'Del más reciente al más antiguo, cada uno con su URL firmada y temporal.',
  })
  @ApiOkResponse({ type: PazYSalvoRespuestaDto, isArray: true })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description:
      'El contrato no existe o no pertenece al arrendador autenticado.',
  })
  listar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.pazYSalvo.listarDeArrendador(id, arrendadorId);
  }

  @Get(':id/paz-y-salvo/:documentoId')
  @ApiOperation({
    summary: 'Descargar un paz y salvo de un contrato (arrendador)',
    description:
      'Devuelve el documento con una URL firmada y temporal nueva para descargar el PDF.',
  })
  @ApiOkResponse({ type: PazYSalvoRespuestaDto })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description:
      'El contrato o el documento no existen, o no son del arrendador autenticado.',
  })
  obtener(
    @Param('id', ParseIdPipe) id: string,
    @Param('documentoId', ParseIdPipe) documentoId: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.pazYSalvo.obtenerDeArrendador(id, documentoId, arrendadorId);
  }
}

/** Paz y salvo de un contrato vinculado al inquilino: solo lectura y descarga. */
@ApiTags('Paz y salvo')
@Controller('inquilino')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class PazYSalvoInquilinoController {
  constructor(
    private readonly pazYSalvo: PazYSalvoService,
    private readonly anulaciones: AnulacionPazYSalvoService,
  ) {}

  @Post('contratos/:id/paz-y-salvo/:documentoId/responder-anulacion')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Aceptar o no que se anule un paz y salvo (inquilino)',
    description:
      'Solo desde la cuenta. Con ACEPTO deja de valer y la página para comprobarlo lo dice; con NO_ACEPTO, o sin responder, sigue vigente.',
  })
  @ApiOkResponse({ type: PazYSalvoRespuestaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({ description: NO_ESTA })
  @ApiConflictResponse({ description: 'SIN_ANULACION_PEDIDA.' })
  async responderAnulacion(
    @Param('id', ParseIdPipe) contratoId: string,
    @Param('documentoId', ParseIdPipe) documentoId: string,
    @Body() { respuesta }: ResponderPropuestaDto,
    @InquilinoActual() inquilinoId: string,
  ): Promise<PazYSalvoRespuestaDto> {
    const quien = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    await this.anulaciones.responder(
      { contratoId, documentoId, quien },
      respuesta,
    );
    return this.pazYSalvo.obtenerDeInquilino(
      inquilinoId,
      contratoId,
      documentoId,
    );
  }

  @Get('contratos/:id/paz-y-salvo')
  @ApiOperation({
    summary: 'Paz y salvo emitidos de un contrato (inquilino)',
    description:
      'Del más reciente al más antiguo, cada uno con su URL firmada y temporal.',
  })
  @ApiOkResponse({ type: PazYSalvoRespuestaDto, isArray: true })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description:
      'El contrato no existe, es de otro inquilino, no está vinculado o está cancelado.',
  })
  listar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.pazYSalvo.listarDeInquilino(inquilinoId, id);
  }

  @Get('contratos/:id/paz-y-salvo/:documentoId')
  @ApiOperation({
    summary: 'Descargar un paz y salvo de un contrato (inquilino)',
    description:
      'Devuelve el documento con una URL firmada y temporal nueva para descargar el PDF.',
  })
  @ApiOkResponse({ type: PazYSalvoRespuestaDto })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description:
      'El contrato o el documento no existen, o no son del inquilino autenticado.',
  })
  obtener(
    @Param('id', ParseIdPipe) id: string,
    @Param('documentoId', ParseIdPipe) documentoId: string,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.pazYSalvo.obtenerDeInquilino(inquilinoId, id, documentoId);
  }
}
