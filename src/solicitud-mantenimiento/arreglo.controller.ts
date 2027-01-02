import {
  applyDecorators,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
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
import { RolSolicitante } from '@prisma/client';
import type { Response } from 'express';
import { PermiteAyudante } from '../ayudante/permite-ayudante';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import {
  type ArchivosPorCampo,
  interceptorArchivosValidados,
} from '../common/interceptor-archivos';
import {
  TAMANO_MAXIMO_COMPROBANTE,
  TIPOS_ARCHIVO_COMPROBANTE,
  TIPOS_ARCHIVO_FOTO_INVENTARIO,
} from '../common/limites-archivo.constants';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { ApiCuerpoConArchivos } from '../servicio/api-factura';
import { ArregloService, MAXIMO_SEGUIMIENTOS } from './arreglo.service';
import {
  AgregarSeguimientoDto,
  AnotarArregloDto,
  CambiarArregloDto,
  ResponderArregloDto,
} from './dto/arreglo.dto';
import {
  DetalleSolicitudArrendadorDto,
  DetalleSolicitudInquilinoDto,
} from './dto/solicitud-respuesta.dto';

const ApiClave = () =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido no repite nada y responde con `Idempotent-Replayed: true`.',
    }),
    ApiUnprocessableEntityResponse({
      description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
    }),
  );

const NO_ES_SUYO = 'El arreglo no existe o no es suyo.';

const ApiSeguimiento = () =>
  applyDecorators(
    UseInterceptors(
      interceptorArchivosValidados(
        ['archivo'],
        TIPOS_ARCHIVO_COMPROBANTE,
        TAMANO_MAXIMO_COMPROBANTE,
      ),
    ),
    ApiOperation({
      summary: 'Agregar una nota, una foto o una factura a un arreglo',
      description: `Solo se agrega: nada se cambia ni se borra. Hasta ${MAXIMO_SEGUIMIENTOS} por arreglo. La FACTURA que sube quien arrienda no la ve quien vive ahí.`,
    }),
    ApiCuerpoConArchivos(AgregarSeguimientoDto, {
      archivo: 'JPEG, PNG o PDF (el PDF, solo con FACTURA), hasta 10 MB.',
    }),
    ApiClave(),
    ApiBadRequestResponse({
      description:
        'VALIDACION, SEGUIMIENTO_INCOMPLETO o IDEMPOTENCY_KEY_INVALIDA.',
    }),
    ApiNotFoundResponse({ description: NO_ES_SUYO }),
    ApiConflictResponse({
      description: 'DEMASIADOS_SEGUIMIENTOS o SOLICITUD_EN_PROCESO.',
    }),
  );

function marcar(respuesta: Response, repetido: boolean) {
  if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
}

@ApiTags('Solicitudes de Mantenimiento')
@Controller('contratos/:id/arreglos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ArreglosDelContratoController {
  constructor(private readonly arreglos: ArregloService) {}

  @PermiteAyudante('ARREGLOS')
  @Post()
  @ApiOperation({
    summary: 'Anotar un arreglo como arrendador',
    description:
      'Uno que le pidieron de palabra o que hizo por su cuenta. Con `resuelta_el` entra ya RESUELTO; en un contrato terminado es lo único que se admite. Quien vive ahí recibe un aviso si ya tiene su cuenta.',
  })
  @ApiClave()
  @ApiCreatedResponse({ type: DetalleSolicitudArrendadorDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION, FECHAS_INVALIDAS, VISITA_PASADA, VISITA_SIN_DIA o IDEMPOTENCY_KEY_INVALIDA.',
  })
  @ApiNotFoundResponse({ description: 'El contrato no es del arrendador.' })
  @ApiConflictResponse({
    description: 'CONTRATO_NO_ACTIVO o SOLICITUD_EN_PROCESO.',
  })
  async anotar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() dto: AnotarArregloDto,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    const { arreglo, repetido } = await this.arreglos.anotar(
      id,
      arrendadorId,
      dto,
      clave,
    );
    marcar(respuesta, repetido);
    return arreglo;
  }
}

@ApiTags('Solicitudes de Mantenimiento')
@Controller('solicitudes-mantenimiento/:id')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ArregloArrendadorController {
  constructor(private readonly arreglos: ArregloService) {}

  @PermiteAyudante('ARREGLOS')
  @Patch()
  @ApiOperation({
    summary: 'Cambiar el título, la visita, el costo o quién lo arregló',
    description:
      'Lo que no llega queda como estaba y null lo quita. Un arreglo RESUELTO ya no admite visita; lo demás sí.',
  })
  @ApiOkResponse({ type: DetalleSolicitudArrendadorDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, VISITA_PASADA o VISITA_SIN_DIA.',
  })
  @ApiNotFoundResponse({ description: NO_ES_SUYO })
  @ApiConflictResponse({ description: 'ARREGLO_RESUELTO.' })
  cambiar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() dto: CambiarArregloDto,
  ) {
    return this.arreglos.cambiar(id, arrendadorId, dto);
  }

  @PermiteAyudante('ARREGLOS')
  @Post('seguimientos')
  @ApiSeguimiento()
  @ApiCreatedResponse({ type: DetalleSolicitudArrendadorDto })
  async agregar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() dto: AgregarSeguimientoDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    const { arreglo, repetido } = await this.arreglos.agregarSeguimiento(
      id,
      { rol: RolSolicitante.ARRENDADOR, id: arrendadorId },
      dto,
      archivos?.archivo?.[0],
      clave,
    );
    marcar(respuesta, repetido);
    return arreglo;
  }
}

@ApiTags('Solicitudes de Mantenimiento')
@Controller('inquilino/solicitudes/:id')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class ArregloInquilinoController {
  constructor(private readonly arreglos: ArregloService) {}

  @Post('seguimientos')
  @ApiSeguimiento()
  @ApiCreatedResponse({ type: DetalleSolicitudInquilinoDto })
  async agregar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
    @Body() dto: AgregarSeguimientoDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<DetalleSolicitudInquilinoDto> {
    const { arreglo, repetido } = await this.arreglos.agregarSeguimiento(
      id,
      { rol: RolSolicitante.INQUILINO, id: inquilinoId },
      dto,
      archivos?.archivo?.[0],
      clave,
    );
    marcar(respuesta, repetido);
    return arreglo;
  }

  @Post('respuesta')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    interceptorArchivosValidados(
      ['foto'],
      TIPOS_ARCHIVO_FOTO_INVENTARIO,
      TAMANO_MAXIMO_COMPROBANTE,
    ),
  )
  @ApiOperation({
    summary: 'Decir si un arreglo quedó bien o sigue dañado',
    description:
      'Solo con el arreglo RESUELTO. QUEDO_BIEN lo cierra. SIGUE_DANADO lo vuelve a EN_PROCESO, mientras el contrato siga activo. No responder no bloquea nada ni cuenta como un sí.',
  })
  @ApiCuerpoConArchivos(ResponderArregloDto, {
    foto: 'JPEG o PNG de hasta 10 MB.',
  })
  @ApiOkResponse({ type: DetalleSolicitudInquilinoDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION o SEGUIMIENTO_INCOMPLETO.',
  })
  @ApiNotFoundResponse({ description: NO_ES_SUYO })
  @ApiConflictResponse({
    description: 'ARREGLO_NO_RESUELTO, ARREGLO_CERRADO o CONTRATO_NO_ACTIVO.',
  })
  responder(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
    @Body() dto: ResponderArregloDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
  ): Promise<DetalleSolicitudInquilinoDto> {
    return this.arreglos.responder(id, inquilinoId, dto, archivos?.foto?.[0]);
  }
}
