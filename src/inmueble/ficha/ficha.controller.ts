import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Res,
  UploadedFiles,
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
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { PermiteAyudante } from '../../ayudante/permite-ayudante';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import {
  type ArchivosPorCampo,
  interceptorArchivosValidados,
} from '../../common/interceptor-archivos';
import {
  TAMANO_MAXIMO_FOTO_INVENTARIO,
  TIPOS_ARCHIVO_FOTO_INVENTARIO,
} from '../../common/limites-archivo.constants';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../../idempotencia/clave-idempotencia.decorator';
import {
  ActualizarFichaDto,
  ActualizarFotoFichaDto,
  FichaUnidadDto,
  FotoFichaDto,
  OrdenarFotosFichaDto,
  SubirFotoFichaDto,
} from './dto/ficha.dto';
import { FichaService } from './ficha.service';

const TAMANO_MAXIMO_MINIATURA = 100 * 1024;

@ApiTags('Ficha de la unidad')
@Controller('inmuebles/:inmuebleId/unidades/:unidadId')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: 'La unidad o la foto no existe.' })
export class FichaController {
  constructor(private readonly ficha: FichaService) {}

  @PermiteAyudante('SIEMPRE')
  @Get('ficha')
  @ApiOperation({
    summary: 'La ficha de la unidad: datos, fotos y lo que falta responder',
  })
  @ApiOkResponse({ type: FichaUnidadDto })
  ver(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FichaUnidadDto> {
    return this.ficha.ver({ inmuebleId, unidadId, arrendadorId });
  }

  @Patch('ficha')
  @ApiOperation({
    summary: 'Cambiar los datos de la ficha',
    description:
      'Solo cambia lo que viene; `null` deja el dato sin responder. No cambia ningún contrato ya hecho.',
  })
  @ApiOkResponse({ type: FichaUnidadDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, SIN_CAMPOS o ADMINISTRACION_SIN_VALOR.',
  })
  actualizar(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @Body() dto: ActualizarFichaDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FichaUnidadDto> {
    return this.ficha.actualizar({ inmuebleId, unidadId, arrendadorId }, dto);
  }

  @Post('fotos')
  @UseInterceptors(
    interceptorArchivosValidados(
      ['foto', 'miniatura'],
      TIPOS_ARCHIVO_FOTO_INVENTARIO,
      TAMANO_MAXIMO_FOTO_INVENTARIO,
    ),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Agregar una foto a la ficha (hasta 20)',
    description:
      'A la foto y a la miniatura se les quitan los datos de ubicación al llegar; la orientación queda igual.',
  })
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['foto', 'espacio'],
      properties: {
        foto: {
          type: 'string',
          format: 'binary',
          description: 'JPEG o PNG.',
        },
        miniatura: {
          type: 'string',
          format: 'binary',
          description:
            'La misma foto en pequeño, para las listas: JPEG o PNG de hasta 100 KB. Sin ella se usa la grande.',
        },
        espacio: {
          type: 'string',
          maxLength: 60,
          description: 'Sala, cocina, baño…',
        },
        visible: { type: 'boolean', default: true },
        tomada_en: {
          type: 'string',
          format: 'date-time',
          description: 'Cuándo se tomó. Por defecto, ahora.',
        },
      },
    },
  })
  @ApiCreatedResponse({ type: FotoFichaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o FECHA_FUTURA.' })
  @ApiConflictResponse({ description: 'LIMITE_DE_FOTOS.' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'No es una foto JPEG o PNG (ARCHIVO_CONTENIDO_INVALIDO).',
  })
  @ApiPayloadTooLargeResponse({
    description:
      'CARGA_DEMASIADO_GRANDE: la foto pasa de 10 MB o la miniatura de 100 KB.',
  })
  async subirFoto(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @Body() dto: SubirFotoFichaDto,
    @ArrendadorActual() arrendadorId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<FotoFichaDto> {
    const foto = archivos?.foto?.[0];
    const miniatura = archivos?.miniatura?.[0];
    if (!foto) {
      throw new BadRequestException('La foto es obligatoria.');
    }
    if (miniatura && miniatura.size > TAMANO_MAXIMO_MINIATURA) {
      throw new PayloadTooLargeException({
        codigo: 'CARGA_DEMASIADO_GRANDE',
        mensaje:
          'La miniatura es muy grande. El tamaño máximo es 100 KB; también puedes no mandarla.',
      });
    }
    const { valor, repetido } = await this.ficha.subirFoto(
      { inmuebleId, unidadId, arrendadorId },
      dto,
      foto,
      miniatura,
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return valor;
  }

  // Antes que `fotos/:fotoId`: si no, «orden» se leería como un id.
  @Patch('fotos/orden')
  @ApiOperation({ summary: 'Ordenar las fotos de la ficha' })
  @ApiOkResponse({ type: FichaUnidadDto })
  @ApiConflictResponse({
    description:
      'FOTOS_DESACTUALIZADAS: la lista no trae exactamente las fotos que hay hoy.',
  })
  ordenar(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @Body() { ids }: OrdenarFotosFichaDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FichaUnidadDto> {
    return this.ficha.ordenar({ inmuebleId, unidadId, arrendadorId }, ids);
  }

  @Patch('fotos/:fotoId')
  @ApiOperation({
    summary:
      'Cambiar el espacio de una foto, si se muestra, o si sale una tomada con alguien viviendo ahí',
  })
  @ApiOkResponse({ type: FotoFichaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o SIN_CAMPOS.' })
  @ApiConflictResponse({
    description:
      'FOTO_SIN_NADIE_VIVIENDO: `mostrar_habitada` en una foto que ya puede salir.',
  })
  actualizarFoto(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @Param('fotoId', ParseIdPipe) fotoId: string,
    @Body() dto: ActualizarFotoFichaDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FotoFichaDto> {
    return this.ficha.actualizarFoto(
      { inmuebleId, unidadId, arrendadorId },
      fotoId,
      dto,
    );
  }

  @Delete('fotos/:fotoId')
  @ApiOperation({
    summary: 'Quitar una foto de la ficha',
    description:
      'Si ya se usó en una entrega, la copia de ese contrato no se toca.',
  })
  @ApiOkResponse({ type: FichaUnidadDto })
  retirarFoto(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @Param('fotoId', ParseIdPipe) fotoId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FichaUnidadDto> {
    return this.ficha.retirarFoto(
      { inmuebleId, unidadId, arrendadorId },
      fotoId,
    );
  }
}
