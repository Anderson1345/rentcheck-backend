import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import { CuerpoEstrictoPipe } from '../../common/pipes/cuerpo-estricto.pipe';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe';
import { PortalActivoGuard } from '../portal-activo';
import { BusquedasService, MAXIMO_BUSQUEDAS } from './busquedas.service';
import {
  BusquedaGuardadaDto,
  CambiarBusquedaDto,
  DemandaDto,
  GuardarBusquedaDto,
} from './dto';

/** Para `CuerpoEstrictoPipe`: el parámetro no puede ser una clase. */
type Cuerpo<T> = { [K in keyof T]: T[K] };

const LO_QUE_NO_SIRVE =
  'VALIDACION (datos inválidos o campos de más), BUSQUEDA_SIN_FILTROS (no se escogió nada) o LUGAR_CON_DATOS (un lugar trae una dirección o un celular).';
const NO_ESTA = 'NO_ENCONTRADO: no existe o no es tuya.';

@ApiTags('Portal')
@Controller('inquilino/busquedas')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class BusquedasController {
  constructor(private readonly busquedas: BusquedasService) {}

  @Get()
  @ApiOperation({ summary: 'Mis búsquedas guardadas, la primera primero' })
  @ApiOkResponse({ type: [BusquedaGuardadaDto] })
  listar(
    @InquilinoActual() inquilinoId: string,
  ): Promise<BusquedaGuardadaDto[]> {
    return this.busquedas.listar(inquilinoId);
  }

  @Post()
  @ApiOperation({
    summary: '«Avísame»: guardar una búsqueda',
    description: `Los mismos filtros de \`GET /portal/anuncios\`. No avisa lo que ya estaba publicado: para eso está buscar. Hasta ${MAXIMO_BUSQUEDAS} por persona, encendidas o no; guardar otra vez lo mismo deja una sola. Llegan como mucho 5 avisos de estos al día; lo que pase de ahí sale al día siguiente, todo en un aviso.`,
  })
  @ApiBody({ type: GuardarBusquedaDto })
  @ApiCreatedResponse({ type: BusquedaGuardadaDto })
  @ApiBadRequestResponse({ description: LO_QUE_NO_SIRVE })
  @ApiConflictResponse({
    description: `MAXIMO_DE_BUSQUEDAS: ya hay ${MAXIMO_BUSQUEDAS} (\`detalles.maximo\`).`,
  })
  guardar(
    @InquilinoActual() inquilinoId: string,
    @Body(new CuerpoEstrictoPipe(GuardarBusquedaDto))
    cuerpo: Cuerpo<GuardarBusquedaDto>,
  ): Promise<BusquedaGuardadaDto> {
    return this.busquedas.guardar(inquilinoId, cuerpo);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Cambiar una búsqueda, apagarla o encenderla',
    description:
      'Lo que no llega queda como estaba y `null` quita ese filtro. Al cambiar los filtros o volver a encenderla, solo avisa lo que salga desde ese momento.',
  })
  @ApiBody({ type: CambiarBusquedaDto })
  @ApiOkResponse({ type: BusquedaGuardadaDto })
  @ApiBadRequestResponse({
    description: `SIN_CAMPOS (no llegó nada), ${LO_QUE_NO_SIRVE}`,
  })
  @ApiNotFoundResponse({ description: NO_ESTA })
  cambiar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
    @Body(new CuerpoEstrictoPipe(CambiarBusquedaDto))
    cuerpo: Cuerpo<CambiarBusquedaDto>,
  ): Promise<BusquedaGuardadaDto> {
    return this.busquedas.cambiar(inquilinoId, id, cuerpo);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Borrar una búsqueda' })
  @ApiNoContentResponse({ description: 'Borrada.' })
  @ApiNotFoundResponse({ description: NO_ESTA })
  borrar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<void> {
    return this.busquedas.borrar(inquilinoId, id);
  }
}

@ApiTags('Portal')
@Controller('anuncios')
@UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class DemandaController {
  constructor(private readonly busquedas: BusquedasService) {}

  @Get(':id/demanda')
  @ApiOperation({
    summary: 'Cuántas personas buscan algo como este anuncio',
    description:
      'Personas distintas con una búsqueda guardada y encendida en la que este anuncio cumple todo lo que pidieron: zona, valor al mes con todo, y lo demás. Nunca dice quiénes. Con menos de 3 no dice cuántas, para que nadie quede señalado.',
  })
  @ApiOkResponse({ type: DemandaDto })
  @ApiNotFoundResponse({
    description: 'NO_ENCONTRADO: no existe o no es tuyo.',
  })
  demanda(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<DemandaDto> {
    return this.busquedas.demanda(id, arrendadorId);
  }
}
