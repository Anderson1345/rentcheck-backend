import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import {
  AbrirInvitacionDto,
  InvitacionAbiertaDto,
  InvitacionTomadaDto,
  TomarInvitacionDto,
} from './dto/invitacion.dto';
import { InvitacionService } from './invitacion.service';

const NO_DISPONIBLE =
  'INVITACION_NO_DISPONIBLE: no existe, venció, se anuló o la tomó otra persona. Siempre la misma respuesta.';

/** La invitación de «Mi arriendo», del lado de quien arrienda y con su cuenta (BK2 G7). */
@ApiTags('Mi arriendo')
@Controller('invitaciones-arriendo')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class InvitacionController {
  constructor(private readonly invitaciones: InvitacionService) {}

  @Get()
  @ApiOperation({
    summary: 'Las invitaciones que tomó y qué le respondieron',
  })
  @ApiOkResponse({ type: InvitacionTomadaDto, isArray: true })
  tomadas(@ArrendadorActual() yo: string): Promise<InvitacionTomadaDto[]> {
    return this.invitaciones.tomadas(yo);
  }

  @Post('abrir')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Ver lo que le compartieron en una invitación',
    description:
      'No toma la invitación ni deja nada escrito. `para_llenar` sirve para el formulario de `tomar`.',
  })
  @ApiOkResponse({ type: InvitacionAbiertaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_DISPONIBLE })
  @ApiTooManyRequestsResponse({ description: 'Demasiados intentos.' })
  abrir(
    @ArrendadorActual() yo: string,
    @Body() { codigo }: AbrirInvitacionDto,
  ): Promise<InvitacionAbiertaDto> {
    return this.invitaciones.abrir(codigo, yo);
  }

  @Post(':id/tomar')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Decir que es quien arrienda',
    description:
      'Lleva los datos de `POST /contratos/existente` y qué pagos recibió. No crea nada: espera a que quien vive ahí responda. Mientras tanto se puede corregir tomándola otra vez.',
  })
  @ApiOkResponse({ type: InvitacionTomadaDto })
  @ApiBadRequestResponse({
    description:
      'Los de `POST /contratos/existente`, PAGO_NO_COMPARTIDO o PERIODO_INVALIDO (un pago de un mes que no entra en las cuentas).',
  })
  @ApiNotFoundResponse({
    description: `${NO_DISPONIBLE} También si la unidad no es suya.`,
  })
  @ApiConflictResponse({
    description:
      'YA_TIENE_CONTRATO, TRASLAPE_DE_CONTRATOS o PERIODO_YA_PAGADO (dos pagos completos del mismo mes).',
  })
  tomar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Body() dto: TomarInvitacionDto,
  ): Promise<InvitacionTomadaDto> {
    return this.invitaciones.tomar(id, yo, dto);
  }
}
