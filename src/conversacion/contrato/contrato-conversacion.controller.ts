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
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe';
import { PortalActivoGuard } from '../../portal/portal-activo';
import { Conflicto, ConflictoAlEscribir, NoEsta } from '../documentar';
import {
  AceptarContratoDto,
  ContratoLlenoDto,
  ContratoPorAceptarDto,
} from './contrato-conversacion.dto';
import { ContratoConversacionService } from './contrato-conversacion.service';

const SIN_CONTRATO =
  'SIN_CONTRATO: no hay contrato, se canceló o ya lo tomó otra cuenta. NO_ENCONTRADO: la conversación no existe o es de otras personas, o el portal está apagado.';

@ApiTags('Conversaciones')
@Controller('conversaciones/:id')
@UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ContratoLlenoController {
  constructor(private readonly contratos: ContratoConversacionService) {}

  @Get('contrato-lleno')
  @ApiOperation({
    summary: 'El contrato para esta persona, con lo que ya se sabe',
    description:
      'No crea nada. `contrato` son los campos de `POST /contratos` que ya se saben, con su `conversacion_id`; `faltan`, los que hay que llenar.',
  })
  @ApiOkResponse({ type: ContratoLlenoDto })
  @NoEsta('La conversación')
  @ConflictoAlEscribir(
    'CONVERSACION_CON_CONTRATO: ya salió uno de aquí; `detalles.contrato_id` dice cuál.',
  )
  lleno(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<ContratoLlenoDto> {
    return this.contratos.lleno(id, yo);
  }
}

@ApiTags('Conversaciones')
@Controller('inquilino/conversaciones/:id')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class ContratoPorAceptarController {
  constructor(private readonly contratos: ContratoConversacionService) {}

  @Get('contrato')
  @ApiOperation({
    summary: 'El contrato que te hicieron en esta conversación',
    description:
      'El PDF completo y lo esencial, antes de aceptarlo. Los datos para pagar no van aquí: solo están en el PDF. Si hay algo mal, no se responde nada: se sigue escribiendo en la conversación.',
  })
  @ApiOkResponse({ type: ContratoPorAceptarDto })
  @ApiNotFoundResponse({ description: SIN_CONTRATO })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<ContratoPorAceptarDto> {
    return this.contratos.ver(id, yo);
  }

  @Post('aceptar-contrato')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Aceptar el contrato, sin escribir el código',
    description:
      'Con el documento que dice el contrato: el número en `cedula` y, si no es cédula de ciudadanía, `tipo_documento`. Queda en tu cuenta y el código de acceso ya no sirve. Repetirlo no hace nada.',
  })
  @ApiOkResponse({ type: ContratoPorAceptarDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({
    description: `${SIN_CONTRATO} Con el mensaje «Código de acceso no válido»: el documento no es el del contrato, o el contrato no puede quedar en esta cuenta; cuenta como intento fallido.`,
  })
  @Conflicto(
    'CONTRATO_CAMBIO: se corrigió después de `documento_version`; hay que verlo otra vez.',
    'CONTRATO_SIN_DOCUMENTO: el PDF todavía no está listo.',
  )
  @ApiTooManyRequestsResponse({
    description:
      'DEMASIADOS_INTENTOS: cinco fallidos seguidos, juntos con los de escribir un código; espera 15 minutos. DEMASIADAS_SOLICITUDES: espera un minuto.',
  })
  aceptar(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: AceptarContratoDto,
    @InquilinoActual() yo: string,
  ): Promise<ContratoPorAceptarDto> {
    return this.contratos.aceptar(id, yo, dto);
  }
}
