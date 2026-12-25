import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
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
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import {
  CrearEnlaceDto,
  EnlaceCreadoDto,
  EnlaceDto,
  FiltroEnlacesDto,
} from './enlace.dto';
import { EnlaceService, MAXIMO_LISTADOS } from './enlace.service';

@ApiTags('Enlaces privados')
@Controller()
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class EnlaceController {
  constructor(private readonly enlaces: EnlaceService) {}

  @Post('pagos/:id/enlaces')
  @ApiOperation({
    summary: 'Crear un enlace para que el inquilino vea un recibo o responda',
    description:
      'Para quien no usa la app: se abre en el navegador, sin cuenta. `url` se devuelve SOLO aquí. Vence en 7 días.',
  })
  @ApiCreatedResponse({ type: EnlaceCreadoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: 'El pago no es del arrendador.' })
  @ApiConflictResponse({
    description:
      'PAGO_NO_APROBADO, PAGO_NO_ADMITE_RESPUESTA (no lo anotó el arrendador), PAGO_YA_RESPONDIDO o DEMASIADOS_ENLACES (20 vigentes por contrato).',
  })
  crear(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: CrearEnlaceDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<EnlaceCreadoDto> {
    return this.enlaces.crear(id, arrendadorId, dto.proposito);
  }

  @Get('enlaces')
  @ApiOperation({
    summary: 'Los enlaces del arrendador',
    description: `Del más nuevo al más viejo, hasta ${MAXIMO_LISTADOS}. Sin la dirección.`,
  })
  @ApiOkResponse({ type: EnlaceDto, isArray: true })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  listar(
    @Query() { estado }: FiltroEnlacesDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<EnlaceDto[]> {
    return this.enlaces.listar(arrendadorId, estado);
  }

  @Post('enlaces/:id/anular')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Anular un enlace',
    description:
      'Deja de abrir de inmediato. Lo que ya se respondió se conserva. Repetirlo responde lo mismo.',
  })
  @ApiOkResponse({ type: EnlaceDto })
  @ApiNotFoundResponse({ description: 'El enlace no es del arrendador.' })
  anular(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<EnlaceDto> {
    return this.enlaces.anular(id, arrendadorId);
  }
}
