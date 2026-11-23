import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { TopeCanonUnidadDto } from './dto/tope-canon-unidad.dto';
import type { RespuestaTopeCanon } from './resolver-tope-unidad';
import { TopeCanonService } from './tope-canon.service';

@ApiTags('Tope del canon')
@Controller('unidades')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class TopeCanonController {
  constructor(private readonly topeCanon: TopeCanonService) {}

  @Get(':id/tope-canon')
  @ApiOperation({
    summary: 'Tope legal del canon mensual de una unidad (solo arrendador)',
    description:
      'Calcula el tope de la Ley 820 (1 % de 2 × avalúo catastral, o del valor comercial declarado si es menor) ' +
      'con los datos del inmueble. Solo se calcula si la unidad es un apartamento o una casa residencial y es ' +
      'la única unidad del inmueble. Motivos sin tope: NO_APLICA (local, parqueadero o uso comercial), ' +
      'SIN_AVALUO (faltan avalúo y valor comercial) y PARTE_DEL_INMUEBLE (habitación o inmueble con varias ' +
      'unidades: no hay fórmula oficial de reparto). Si el canon de un contrato supera el tope se advierte y se ' +
      'pide confirmación explícita; no se bloquea. El inquilino no ve este dato.',
  })
  @ApiOkResponse({ type: TopeCanonUnidadDto })
  @ApiNotFoundResponse({
    description: 'La unidad no existe o no es de este arrendador.',
  })
  obtener(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RespuestaTopeCanon> {
    return this.topeCanon.obtenerTopeUnidad(arrendadorId, id);
  }
}
