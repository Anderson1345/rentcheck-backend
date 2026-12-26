import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CodigoDeAnuncioPipe } from '../codigo-anuncio.pipe';
import { PortalActivoGuard } from '../portal-activo';
import { HistoriaDelLugarDto } from './dto';
import { HistoriaService } from './historia.service';

const POR_MINUTO = 60;

@ApiTags('Portal')
@Controller('portal/anuncios')
@UseGuards(PortalActivoGuard)
export class HistoriaController {
  constructor(private readonly historia: HistoriaService) {}

  @Get(':codigo/historia')
  @Throttle({ default: { limit: POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({
    summary: 'La historia del lugar, sin cuenta',
    description:
      'Arriendos que terminaron y arreglos resueltos, solo de este lugar. Sale de los registros: quien arrienda no la puede cambiar. No dice quién vivió ahí, ni valores, atrasos o desacuerdos, ni si un arriendo terminó antes de tiempo.',
  })
  @ApiOkResponse({ type: HistoriaDelLugarDto })
  @ApiNotFoundResponse({
    description:
      'Lo mismo que el anuncio. ANUNCIO_ARRENDADO: ya se arrendó. NO_ENCONTRADO: no existe, ya no se ve o el portal está apagado.',
  })
  @ApiTooManyRequestsResponse({
    description: `DEMASIADAS_SOLICITUDES: más de ${POR_MINUTO} por minuto desde la misma dirección.`,
  })
  delAnuncio(
    @Param('codigo', CodigoDeAnuncioPipe) codigo: string,
  ): Promise<HistoriaDelLugarDto> {
    return this.historia.delAnuncio(codigo);
  }
}
