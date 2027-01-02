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
  ApiCreatedResponse,
  ApiNoContentResponse,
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
import { accesoNoEncontrado } from './acceso-vivo';
import {
  AyudanteDto,
  AyudanteInvitadoDto,
  AyudoADto,
  CodigoDeAyudaDto,
  InicioAyudanteDto,
  InvitacionDeAyudaDto,
  InvitarAyudanteDto,
} from './ayudante.dto';
import { AyudanteService, MAXIMO_AYUDANTES } from './ayudante.service';
import { ayudaEnCurso } from './contexto';
import { PermiteAyudante } from './permite-ayudante';

const NO_SIRVE =
  'CODIGO_NO_SIRVE: inventado, vencido, quitado o usado por otra cuenta. Siempre la misma respuesta.';
const DEMASIADOS =
  'DEMASIADOS_INTENTOS: cinco códigos malos seguidos bloquean 15 minutos.';

/** Alguien que le ayuda a quien arrienda, con su propia cuenta de arrendador (BK4 J3). */
@ApiTags('Ayudantes')
@Controller('ayudantes')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class AyudanteController {
  constructor(private readonly ayudantes: AyudanteService) {}

  @Post()
  @ApiOperation({
    summary: 'Invitar a alguien para que ayude',
    description: `El código sale solo aquí y vale 7 días. Hasta ${MAXIMO_AYUDANTES} personas, contando las invitaciones sin responder. Los permisos no se cambian: se quita y se invita de nuevo.`,
  })
  @ApiCreatedResponse({ type: AyudanteInvitadoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiConflictResponse({ description: 'DEMASIADOS_AYUDANTES.' })
  invitar(
    @ArrendadorActual() yo: string,
    @Body() dto: InvitarAyudanteDto,
  ): Promise<AyudanteInvitadoDto> {
    return this.ayudantes.invitar(yo, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Quiénes te ayudan y qué puede hacer cada quien' })
  @ApiOkResponse({ type: AyudanteDto, isArray: true })
  losMios(@ArrendadorActual() yo: string): Promise<AyudanteDto[]> {
    return this.ayudantes.losMios(yo);
  }

  @Get('a-quien-ayudo')
  @ApiOperation({
    summary: 'A quiénes les ayudas',
    description:
      'Para trabajar por una de ellas, la app manda su `acceso_id` en el encabezado `X-Ayudo-A`. Solo sirve en las rutas que lo documentan: en las demás la respuesta es 403 NO_LO_PUEDES_HACER.',
  })
  @ApiOkResponse({ type: AyudoADto, isArray: true })
  aQuienAyudo(@ArrendadorActual() yo: string): Promise<AyudoADto[]> {
    return this.ayudantes.aQuienAyudo(yo);
  }

  @Get('inicio')
  @PermiteAyudante('SIEMPRE')
  @ApiOperation({
    summary: 'Lo que espera atención de la persona a la que le ayudas',
    description:
      'Es su Panel con solo lo que puedes ver. Exige el encabezado `X-Ayudo-A`.',
  })
  @ApiOkResponse({ type: InicioAyudanteDto })
  @ApiNotFoundResponse({
    description: 'ACCESO_NO_ENCONTRADO, también sin el encabezado.',
  })
  async inicio(): Promise<InicioAyudanteDto> {
    const ayuda = ayudaEnCurso();
    if (!ayuda) throw accesoNoEncontrado();
    return this.ayudantes.inicio(ayuda);
  }

  @Post('invitaciones/abrir')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Ver quién te invita y qué podrás hacer',
    description: 'No acepta nada.',
  })
  @ApiOkResponse({ type: InvitacionDeAyudaDto })
  @ApiNotFoundResponse({ description: NO_SIRVE })
  @ApiConflictResponse({ description: 'ES_TU_INVITACION.' })
  @ApiTooManyRequestsResponse({ description: DEMASIADOS })
  abrir(
    @ArrendadorActual() yo: string,
    @Body() { codigo }: CodigoDeAyudaDto,
  ): Promise<InvitacionDeAyudaDto> {
    return this.ayudantes.abrir(yo, codigo);
  }

  @Post('invitaciones/aceptar')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Aceptar la invitación',
    description: 'Repetirlo desde la misma cuenta responde lo mismo.',
  })
  @ApiOkResponse({ type: AyudoADto })
  @ApiNotFoundResponse({ description: NO_SIRVE })
  @ApiConflictResponse({ description: 'ES_TU_INVITACION o YA_LE_AYUDAS.' })
  @ApiTooManyRequestsResponse({ description: DEMASIADOS })
  aceptar(
    @ArrendadorActual() yo: string,
    @Body() { codigo }: CodigoDeAyudaDto,
  ): Promise<AyudoADto> {
    return this.ayudantes.aceptar(yo, codigo);
  }

  @Post(':id/quitar')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Quitar un acceso: el dueño a quien le ayuda, o quien ayuda sale',
    description:
      'Deja de servir en la petición siguiente. También anula una invitación sin aceptar.',
  })
  @ApiNoContentResponse({ description: 'Quitado.' })
  @ApiNotFoundResponse({
    description: 'ACCESO_NO_ENCONTRADO: no existe, no es tuyo o ya se quitó.',
  })
  quitar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<void> {
    return this.ayudantes.quitar(id, yo);
  }
}
