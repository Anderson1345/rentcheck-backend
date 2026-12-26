import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { PortalActivoGuard } from '../portal/portal-activo';
import { AnuncioService } from './anuncio.service';
import { AnuncioDeUnidadDto, AnuncioPropioDto } from './dto/anuncio-propio.dto';
import { AnuncioPublicoDto } from './dto/anuncio-publico.dto';
import { TextosDelAnuncioDto } from './dto/publicar-anuncio.dto';

/** Todo lo de quien publica. Con el portal apagado, 404 antes de mirar la sesión. */
const DeQuienPublica = () =>
  applyDecorators(
    ApiTags('Anuncios'),
    UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard),
    ApiBearerAuth(),
    ApiNotFoundResponse({
      description:
        'La unidad o el anuncio no existe o es de otra persona, o el portal está apagado.',
    }),
  );

@Controller('inmuebles/:inmuebleId/unidades/:unidadId/anuncio')
@DeQuienPublica()
export class AnuncioDeUnidadController {
  constructor(private readonly anuncios: AnuncioService) {}

  @Get()
  @ApiOperation({
    summary: 'El anuncio de una unidad, si lo hay, y qué falta para publicar',
  })
  @ApiOkResponse({ type: AnuncioDeUnidadDto })
  ver(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioDeUnidadDto> {
    return this.anuncios.deUnidad({ inmuebleId, unidadId, arrendadorId });
  }

  @Get('vista-previa')
  @ApiOperation({
    summary: 'El anuncio tal como lo ve quien busca, aunque no esté publicado',
    description:
      'El mismo cuerpo público, con lo que haya hoy en la ficha. Sin publicar, `codigo` viene vacío.',
  })
  @ApiOkResponse({ type: AnuncioPublicoDto })
  vistaPrevia(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioPublicoDto> {
    return this.anuncios.vistaPrevia({ inmuebleId, unidadId, arrendadorId });
  }

  @Post()
  @ApiOperation({
    summary: 'Publicar la unidad',
    description:
      'El precio, las fotos y los datos salen siempre de la ficha. A las fotos viejas se les quitan antes los datos de ubicación; las que no se puedan quedan en `fotos_que_no_salen`.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido devuelve el mismo anuncio con `Idempotent-Replayed: true`.',
  })
  @ApiCreatedResponse({ type: AnuncioPropioDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION, o TEXTO_CON_DATOS: `detalles.campos` dice en qué campo y qué trae (CELULAR, CORREO, WEB, DIRECCION).',
  })
  @ApiConflictResponse({
    description:
      'ANUNCIO_YA_PUBLICADO (`detalles.anuncio_id`), UNIDAD_OCUPADA, ANUNCIO_INCOMPLETO (`detalles.faltan`, `aviso_matricula` y `fotos_que_no_salen`), ANUNCIO_EN_REVISION (el anterior de la unidad todavía se está revisando) o SOLICITUD_EN_PROCESO.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
  })
  async publicar(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @Body() dto: TextosDelAnuncioDto,
    @ArrendadorActual() arrendadorId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<AnuncioPropioDto> {
    const { valor, repetido } = await this.anuncios.publicar(
      { inmuebleId, unidadId, arrendadorId },
      dto,
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return valor;
  }
}

const CERRADO = 'ANUNCIO_CERRADO: ya se cerró; se puede publicar otro';

@Controller('anuncios')
@DeQuienPublica()
export class AnuncioController {
  constructor(private readonly anuncios: AnuncioService) {}

  @Get()
  @ApiOperation({
    summary:
      'Mis anuncios, con cuántas personas preguntaron y cuántas esperan respuesta',
    description:
      'Primero los que no se han cerrado y, en cada grupo, los más nuevos. Hasta 200.',
  })
  @ApiOkResponse({ type: [AnuncioPropioDto] })
  listar(
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioPropioDto[]> {
    return this.anuncios.listar(arrendadorId);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Cambiar el título o la descripción',
    description: 'Solo cambia lo que viene; `null` o vacío lo borra.',
  })
  @ApiOkResponse({ type: AnuncioPropioDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, SIN_CAMPOS o TEXTO_CON_DATOS.',
  })
  @ApiConflictResponse({ description: `${CERRADO}.` })
  cambiar(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: TextosDelAnuncioDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioPropioDto> {
    return this.anuncios.cambiarTextos(id, arrendadorId, dto);
  }

  @Post(':id/pausar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Dejar de mostrarlo por ahora' })
  @ApiOkResponse({ type: AnuncioPropioDto })
  @ApiConflictResponse({ description: `${CERRADO}.` })
  pausar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioPropioDto> {
    return this.anuncios.pausar(id, arrendadorId);
  }

  @Post(':id/activar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Volver a mostrar uno pausado',
    description: 'También dice que sigue libre: empieza otra vez los 15 días.',
  })
  @ApiOkResponse({ type: AnuncioPropioDto })
  @ApiConflictResponse({
    description: `${CERRADO}, UNIDAD_OCUPADA o ANUNCIO_INCOMPLETO.`,
  })
  activar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioPropioDto> {
    return this.anuncios.activar(id, arrendadorId);
  }

  @Post(':id/sigue-libre')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Confirmar que sigue libre',
    description: 'Empieza otra vez los 15 días que se ve sin confirmar.',
  })
  @ApiOkResponse({ type: AnuncioPropioDto })
  @ApiConflictResponse({
    description: `${CERRADO}, ANUNCIO_PAUSADO (se activa) o UNIDAD_OCUPADA.`,
  })
  sigueLibre(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioPropioDto> {
    return this.anuncios.sigueLibre(id, arrendadorId);
  }

  @Post(':id/quitar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Quitar el anuncio',
    description:
      'No se deshace. Cierra sus conversaciones, cancela las visitas pendientes y le avisa a cada persona.',
  })
  @ApiOkResponse({ type: AnuncioPropioDto })
  quitar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AnuncioPropioDto> {
    return this.anuncios.quitar(id, arrendadorId);
  }
}
