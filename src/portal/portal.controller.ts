import {
  applyDecorators,
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiSecurity,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CodigoDeAnuncioPipe } from './codigo-anuncio.pipe';
import { BuscarAnunciosDto, ZonasQueryDto } from './dto/filtros-portal.dto';
import {
  AnuncioDetalleDto,
  ComparacionDto,
  PaginaDeAnunciosDto,
  ZonasDto,
} from './dto/portal.dto';
import { PortalActivoGuard } from './portal-activo';
import { PortalService } from './portal.service';
import { InquilinoSiLoHay, SesionOpcionalGuard } from './sesion-opcional';

/** Por dirección. Holgado: detrás de una misma dirección puede haber muchos celulares. */
const PorMinuto = (limit: number) =>
  applyDecorators(
    Throttle({ default: { limit, ttl: 60_000 } }),
    ApiTooManyRequestsResponse({
      description: `DEMASIADAS_SOLICITUDES: más de ${limit} por minuto desde la misma dirección.`,
    }),
  );

const NO_DISPONIBLE =
  'NO_ENCONTRADO: no existe, ya no se ve o el portal está apagado; la respuesta es la misma.';

/** Lo que cualquiera puede ver, sin cuenta (R19). */
@ApiTags('Portal')
@Controller('portal')
@UseGuards(PortalActivoGuard)
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get('anuncios')
  @PorMinuto(60)
  @ApiOperation({
    summary: 'Buscar anuncios, sin cuenta',
    description:
      'De a 20, cada uno con una sola foto. Si alguien publica mientras se pasa de página, nada se repite ni se salta. Si a un anuncio le cambian el precio en medio y se está ordenando por precio, ese (y ningún otro) puede salir dos veces o no salir.',
  })
  @ApiOkResponse({ type: PaginaDeAnunciosDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION, o CURSOR_INVALIDO: el cursor está dañado o es de otro orden; se empieza desde el principio.',
  })
  buscar(@Query() pedido: BuscarAnunciosDto): Promise<PaginaDeAnunciosDto> {
    return this.portal.buscar(pedido);
  }

  @Get('zonas')
  @PorMinuto(30)
  @ApiOperation({
    summary: 'Ciudades, localidades y barrios con anuncios, y cuántos',
    description: 'Primero los que más tienen.',
  })
  @ApiOkResponse({ type: ZonasDto })
  zonas(@Query() { ciudad }: ZonasQueryDto): Promise<ZonasDto> {
    return this.portal.zonas(ciudad);
  }

  @Get('comparar')
  @PorMinuto(30)
  @ApiOperation({
    summary: 'Dos anuncios y cuánto cambia el total al mes',
    description: 'Cada uno con una sola foto. No dice cuál es mejor.',
  })
  @ApiQuery({ name: 'a', type: String, description: 'Código de uno.' })
  @ApiQuery({ name: 'b', type: String, description: 'Código del otro.' })
  @ApiOkResponse({ type: ComparacionDto })
  @ApiBadRequestResponse({ description: 'ANUNCIOS_IGUALES.' })
  @ApiNotFoundResponse({
    description: `${NO_DISPONIBLE} \`detalles.codigos\` dice cuáles.`,
  })
  comparar(
    @Query('a', CodigoDeAnuncioPipe) a: string,
    @Query('b', CodigoDeAnuncioPipe) b: string,
  ): Promise<ComparacionDto> {
    return this.portal.comparar(a, b);
  }

  @Get('anuncios/:codigo')
  @UseGuards(SesionOpcionalGuard)
  @PorMinuto(60)
  @ApiBearerAuth()
  @ApiSecurity({})
  @ApiOperation({
    summary: 'Un anuncio con todas sus fotos',
    description:
      'La sesión es opcional: con la de quien busca, `contigo` dice si lo guardó y si ya hay conversación. Una vencida o cerrada es como no tenerla.',
  })
  @ApiOkResponse({ type: AnuncioDetalleDto })
  @ApiNotFoundResponse({
    description: `ANUNCIO_ARRENDADO: ya se arrendó. ${NO_DISPONIBLE}`,
  })
  detalle(
    @Param('codigo', CodigoDeAnuncioPipe) codigo: string,
    @InquilinoSiLoHay() inquilinoId: string | null,
  ): Promise<AnuncioDetalleDto> {
    return this.portal.detalle(codigo, inquilinoId);
  }
}
