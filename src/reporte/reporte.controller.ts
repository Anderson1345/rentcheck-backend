import {
  Body,
  Controller,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { RevisionDelAnuncioDto } from '../anuncio/dto/anuncio-propio.dto';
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
  ExplicarAnuncioDto,
  ReportarAnuncioDto,
  ReporteHechoDto,
} from './dto/reporte.dto';
import { ReporteService } from './reporte.service';

@ApiTags('Reportes y bloqueos')
@Controller('portal/anuncios/:codigo/reportar')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class ReportarController {
  constructor(private readonly reportes: ReporteService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Reportar un anuncio (quien busca)',
    description:
      'Uno por persona y anuncio: repetirlo antes de que se revise cambia el motivo del que ya hizo (200). Quien publicó no se entera de quién fue.',
  })
  @ApiCreatedResponse({ type: ReporteHechoDto })
  @ApiOkResponse({
    type: ReporteHechoDto,
    description: 'Ya lo había reportado: queda con lo nuevo.',
  })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({
    description: 'No hay un anuncio con ese código, o el portal está apagado.',
  })
  @ApiConflictResponse({
    description:
      'REPORTE_YA_REVISADO: esta persona ya lo reportó y ya se revisó.',
  })
  async reportar(
    @Param('codigo') codigo: string,
    @Body() dto: ReportarAnuncioDto,
    @InquilinoActual() inquilinoId: string,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<ReporteHechoDto> {
    const { valor, nuevo } = await this.reportes.reportar(
      codigo,
      inquilinoId,
      dto,
    );
    if (!nuevo) respuesta.status(HttpStatus.OK);
    return valor;
  }
}

@ApiTags('Anuncios')
@Controller('anuncios/:id/explicacion')
@UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ExplicacionController {
  constructor(private readonly reportes: ReporteService) {}

  @Post()
  @ApiOperation({
    summary: 'Contar tu versión de un anuncio en revisión',
    description:
      'Una sola vez en cada revisión; `revision.puede_explicar` del anuncio dice si todavía se puede. No se puede cambiar después.',
  })
  @ApiCreatedResponse({ type: RevisionDelAnuncioDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({
    description:
      'El anuncio no existe o es de otra persona, o el portal está apagado.',
  })
  @ApiConflictResponse({
    description:
      'ANUNCIO_SIN_REVISION, EXPLICACION_YA_ENVIADA o ANUNCIO_CERRADO.',
  })
  explicar(
    @Param('id', ParseIdPipe) id: string,
    @Body() { texto }: ExplicarAnuncioDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RevisionDelAnuncioDto> {
    return this.reportes.explicar(id, arrendadorId, texto);
  }
}
