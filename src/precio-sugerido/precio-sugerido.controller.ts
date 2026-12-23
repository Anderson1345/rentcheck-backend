import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { CuerpoEstrictoPipe } from '../common/pipes/cuerpo-estricto.pipe';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { PrecioSugeridoRespuestaDto } from './dto/precio-sugerido-respuesta.dto';
import { SolicitarPrecioSugeridoDto } from './dto/solicitar-precio-sugerido.dto';
import {
  EstimacionUnidadService,
  type SolicitudPrecio,
} from './estimacion-unidad.service';

@ApiTags('Precio sugerido')
@Controller('unidades')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class PrecioSugeridoController {
  constructor(private readonly estimacion: EstimacionUnidadService) {}

  @Post(':id/precio-sugerido')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Precio sugerido del arriendo de una unidad (solo arrendador)',
    description:
      'Calcula un canon mensual y un rango con reglas fijas del servidor; no guarda ni cambia nada, y no es un avalúo. ' +
      'Compara con los contratos del arrendador en unidades del mismo tipo, uso y ciudad (activos, o terminados hace 12 meses o menos; uno por unidad) y con los comparables que vengan en la petición. ' +
      'Los contratos propios entran con su canon vigente, sin proyectarlo con IPC. Si la unidad está ocupada, su propio contrato no cuenta. ' +
      'Sin comparables responde 200 con `confianza: SIN_DATOS`, sin cifra: solo el tope legal, si aplica, y qué falta. ' +
      'Ni el sugerido ni el rango superan el tope legal. La IA solo lee `descripcion` para sacar características, nunca propone precios; si no está disponible, el cálculo se hace igual con `ia.usada: false`.',
  })
  @ApiBody({ type: SolicitarPrecioSugeridoDto, required: false })
  @ApiOkResponse({ type: PrecioSugeridoRespuestaDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION (datos inválidos o campos de más) o COMPARABLES_FUERA_DE_RANGO (los valores y áreas no dan un canon calculable).',
  })
  @ApiUnauthorizedResponse({
    description: 'Falta el token, está vencido o no es de un arrendador.',
  })
  @ApiNotFoundResponse({
    description: 'La unidad no existe o no es de este arrendador.',
  })
  @ApiTooManyRequestsResponse({ description: 'Más de 20 por minuto.' })
  sugerir(
    @Param('id', ParseIdPipe) id: string,
    @Body(
      new CuerpoEstrictoPipe(SolicitarPrecioSugeridoDto, {
        cuerpoOpcional: true,
      }),
    )
    solicitud: SolicitudPrecio,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<PrecioSugeridoRespuestaDto> {
    return this.estimacion.estimarUnidad(arrendadorId, id, solicitud);
  }
}
