import {
  applyDecorators,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { PortalActivoGuard } from '../portal/portal-activo';
import {
  CompartidoEnConversacionDto,
  CompartirDto,
  EscogerDto,
  HistorialQueSeVeDto,
  MiHistorialDto,
} from './dto';
import { HistorialCompartidoService } from './historial-compartido.service';

const ESCRITURAS_POR_MINUTO = 10;

/** Nada de esto se queda guardado en el camino: al quitarlo, se deja de ver. */
const SinGuardar = () => Header('Cache-Control', 'no-store');

const ESCOGER_MAL =
  'VALIDACION: `dias` es 7, 15 o 30, y `con_opinion` solo trae arriendos de `contratos`.';
const SIN_OPINION =
  'SIN_OPINION: uno de `con_opinion` no tiene una opinión para mostrar.';
const ARRIENDO_AJENO =
  'Uno de los arriendos no existe, no es suyo o todavía no empieza.';

@ApiTags('Historial')
@Controller('inquilino/historial')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class MiHistorialController {
  constructor(private readonly historiales: HistorialCompartidoService) {}

  @Get()
  @SinGuardar()
  @ApiOperation({
    summary: 'Cómo me ha ido en mis arriendos',
    description:
      'Solo lo ve quien lo pide. Los meses se cuentan igual que en el panel. Trae el texto que se lee antes de compartirlo.',
  })
  @ApiOkResponse({ type: MiHistorialDto })
  ver(@InquilinoActual() yo: string): Promise<MiHistorialDto> {
    return this.historiales.mio(yo);
  }

  @Post('vista-previa')
  @HttpCode(HttpStatus.OK)
  @SinGuardar()
  @ApiOperation({
    summary: 'Ver lo que vería quien arrienda',
    description: 'Exactamente lo mismo que recibiría. No comparte nada.',
  })
  @ApiOkResponse({ type: HistorialQueSeVeDto })
  @ApiBadRequestResponse({ description: ESCOGER_MAL })
  @ApiNotFoundResponse({ description: ARRIENDO_AJENO })
  @ApiConflictResponse({ description: SIN_OPINION })
  vistaPrevia(
    @Body() dto: EscogerDto,
    @InquilinoActual() yo: string,
  ): Promise<HistorialQueSeVeDto> {
    return this.historiales.vistaPrevia(yo, dto);
  }
}

const Escritura = () =>
  applyDecorators(
    HttpCode(HttpStatus.OK),
    Throttle({ default: { limit: ESCRITURAS_POR_MINUTO, ttl: 60_000 } }),
    ApiTooManyRequestsResponse({
      description: 'DEMASIADAS_SOLICITUDES: espera un minuto.',
    }),
  );
const SIN_CONVERSACION =
  'La conversación no existe o es de otras personas, o el portal está apagado.';

@ApiTags('Historial')
@Controller('inquilino/conversaciones/:id/historial')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class CompartirHistorialController {
  constructor(private readonly historiales: HistorialCompartidoService) {}

  @Get()
  @SinGuardar()
  @ApiOperation({ summary: 'Qué comparto en esta conversación' })
  @ApiOkResponse({ type: CompartidoEnConversacionDto })
  @ApiNotFoundResponse({ description: SIN_CONVERSACION })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<CompartidoEnConversacionDto> {
    return this.historiales.enConversacion(id, yo);
  }

  @Post()
  @Escritura()
  @SinGuardar()
  @ApiOperation({
    summary: 'Dejar ver mi historial en esta conversación',
    description:
      'Solo lo ve quien arrienda, aquí y hasta el final del último día. Compartir otra vez reemplaza lo anterior. Repetir lo mismo no hace nada.',
  })
  @ApiOkResponse({ type: CompartidoEnConversacionDto })
  @ApiBadRequestResponse({
    description: `${ESCOGER_MAL} También sin \`entiendo: true\`.`,
  })
  @ApiNotFoundResponse({
    description: `${SIN_CONVERSACION} ${ARRIENDO_AJENO}`,
  })
  @ApiConflictResponse({
    description: `NO_PUEDES_ESCRIBIR: la conversación está cerrada o ya no se le puede escribir a esa persona. AUTORIZACION_CAMBIO: el texto cambió; hay que pedir \`GET /inquilino/historial\` y leerlo otra vez. ${SIN_OPINION}`,
  })
  async compartir(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: CompartirDto,
    @InquilinoActual() yo: string,
  ): Promise<CompartidoEnConversacionDto> {
    await this.historiales.compartir(id, yo, dto);
    return this.historiales.enConversacion(id, yo);
  }

  @Delete()
  @Escritura()
  @SinGuardar()
  @ApiOperation({
    summary: 'Dejar de compartir mi historial',
    description:
      'Siempre se puede, también con la conversación cerrada. Quien arrienda deja de verlo enseguida. Repetirlo no hace nada.',
  })
  @ApiOkResponse({ type: CompartidoEnConversacionDto })
  @ApiNotFoundResponse({ description: SIN_CONVERSACION })
  async quitar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<CompartidoEnConversacionDto> {
    await this.historiales.quitar(id, yo);
    return this.historiales.enConversacion(id, yo);
  }
}

@ApiTags('Historial')
@Controller('conversaciones/:id/historial')
@UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class HistorialRecibidoController {
  constructor(private readonly historiales: HistorialCompartidoService) {}

  @Get()
  @SinGuardar()
  @ApiOperation({
    summary: 'El historial que alguien dejó ver en esta conversación',
    description:
      'No se puede pedir ni descargar. No es un puntaje ni una recomendación.',
  })
  @ApiOkResponse({ type: HistorialQueSeVeDto })
  @ApiNotFoundResponse({
    description:
      'NO_ENCONTRADO: no hay nada para mostrar. Siempre la misma respuesta, sin decir por qué.',
  })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<HistorialQueSeVeDto> {
    return this.historiales.recibido(id, yo);
  }
}
