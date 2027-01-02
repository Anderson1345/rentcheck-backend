import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { interceptorArchivo } from '../common/interceptor-archivo';
import { interceptorContenidoArchivo } from '../common/validar-contenido-archivo';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import {
  TAMANO_MAXIMO_FOTO_INVENTARIO,
  TIPOS_ARCHIVO_FOTO_INVENTARIO,
} from '../common/limites-archivo.constants';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { CrearFotoInventarioDto } from './dto/crear-foto-inventario.dto';
import {
  FotoInventarioDto,
  FotosDesdeFichaDto,
} from './dto/fotos-desde-ficha.dto';
import { ListarFotosInventarioQueryDto } from './dto/listar-fotos-inventario-query.dto';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import {
  ApiUnaSolaVez,
  conAvisoDeRepetido,
} from '../idempotencia/una-sola-vez';
import { FotoInventarioService } from './foto-inventario.service';

@ApiTags('Contratos')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class FotoInventarioController {
  constructor(private readonly fotoInventarioService: FotoInventarioService) {}

  @Post(':contratoId/fotos-inventario')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    interceptorArchivo('foto', {
      storage: memoryStorage(),
      fileFilter: (_req, file, callback) => {
        if (!TIPOS_ARCHIVO_FOTO_INVENTARIO.includes(file.mimetype)) {
          callback(
            new UnsupportedMediaTypeException(
              'Tipo de archivo no permitido. Solo se aceptan imágenes JPEG o PNG.',
            ),
            false,
          );
          return;
        }
        callback(null, true);
      },
      limits: { fileSize: TAMANO_MAXIMO_FOTO_INVENTARIO },
    }),
    interceptorContenidoArchivo(TIPOS_ARCHIVO_FOTO_INVENTARIO),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Subir una foto de inventario de un contrato' })
  @ApiUnaSolaVez('la misma foto')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['momento', 'zona', 'foto'],
      properties: {
        momento: {
          type: 'string',
          enum: ['ENTREGA', 'DEVOLUCION'],
          description: 'Momento del inventario (entrega o devolución).',
        },
        zona: {
          type: 'string',
          description: 'Zona del inmueble fotografiada (ej. Cocina).',
        },
        foto: {
          type: 'string',
          format: 'binary',
          description: 'Foto de la zona (JPEG o PNG).',
        },
      },
    },
  })
  @ApiCreatedResponse({
    description: 'Foto de inventario creada exitosamente.',
  })
  @ApiBadRequestResponse({ description: 'Datos del formulario inválidos.' })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiUnsupportedMediaTypeResponse({
    description: 'El tipo de archivo de la foto no está permitido.',
  })
  async crear(
    @Param('contratoId', ParseIdPipe) contratoId: string,
    @UploadedFile() foto: Express.Multer.File,
    @Body() dto: CrearFotoInventarioDto,
    @ArrendadorActual() arrendadorId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    if (!foto) {
      throw new BadRequestException('La foto es obligatoria.');
    }

    return conAvisoDeRepetido(
      respuesta,
      await this.fotoInventarioService.crear(
        contratoId,
        arrendadorId,
        dto,
        foto,
        clave,
      ),
    );
  }

  @Post(':contratoId/fotos-inventario/desde-ficha')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Usar fotos de la ficha de la unidad en la entrega',
    description:
      'Copia cada foto a la entrega de hoy: todas o ninguna. Una que ya está no se repite.',
  })
  @ApiCreatedResponse({ type: [FotoInventarioDto] })
  @ApiNotFoundResponse({
    description:
      'El contrato no existe, o una foto no está en la ficha de su unidad.',
  })
  @ApiConflictResponse({ description: 'CONTRATO_NO_ACTIVO.' })
  @ApiServiceUnavailableResponse({
    description: 'FOTOS_SIN_COPIAR: no quedó ninguna; se puede repetir.',
  })
  crearDesdeFicha(
    @Param('contratoId', ParseIdPipe) contratoId: string,
    @Body() { ids }: FotosDesdeFichaDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FotoInventarioDto[]> {
    return this.fotoInventarioService.crearDesdeFicha(
      contratoId,
      arrendadorId,
      ids,
    );
  }

  @Get(':contratoId/fotos-inventario')
  @ApiOperation({ summary: 'Listar fotos de inventario de un contrato' })
  @ApiOkResponse({
    description:
      'Fotos de inventario del contrato ordenadas por momento, zona y fecha de creación.',
  })
  @ApiQuery({
    name: 'momento',
    required: false,
    enum: ['ENTREGA', 'DEVOLUCION'],
    description: 'Filtrar fotos por momento.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  listar(
    @Param('contratoId', ParseIdPipe) contratoId: string,
    @Query() query: ListarFotosInventarioQueryDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.fotoInventarioService.listar(
      contratoId,
      arrendadorId,
      query.momento,
    );
  }
}
