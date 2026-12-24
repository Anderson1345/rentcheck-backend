import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TitularActual } from '../auth/titular-actual.decorator';
import type { Titular } from '../legal/aceptacion-politica';
import { AvisosService } from './avisos.service';
import {
  CambiarPreferenciasDto,
  DispositivoDto,
  ListoDto,
  PreferenciasDto,
} from './dto/avisos.dto';

/** Avisos al celular, para quien arrienda y para quien vive ahí (BK1 F7). */
@ApiTags('Avisos al celular')
@Controller('avisos')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Falta el token o ya no sirve.' })
export class AvisosController {
  constructor(private readonly avisos: AvisosService) {}

  @Post('dispositivos')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Recibir avisos en este celular',
    description:
      'Se puede repetir cada vez que abre la app. Si el celular era de otra cuenta, pasa a esta y la otra deja de recibir. Solo llegan avisos posteriores.',
  })
  @ApiOkResponse({ type: ListoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  async registrar(
    @TitularActual() titular: Titular,
    @Body() { codigo }: DispositivoDto,
  ): Promise<ListoDto> {
    await this.avisos.registrar(titular, codigo);
    return { listo: true };
  }

  @Post('dispositivos/quitar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'No recibir más avisos en este celular (al cerrar sesión)',
    description:
      'Solo quita el de esta cuenta. Responde lo mismo si no estaba.',
  })
  @ApiOkResponse({ type: ListoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  async quitar(
    @TitularActual() titular: Titular,
    @Body() { codigo }: DispositivoDto,
  ): Promise<ListoDto> {
    await this.avisos.quitar(titular, codigo);
    return { listo: true };
  }

  @Get('preferencias')
  @ApiOperation({ summary: 'Qué avisos recibe en el celular' })
  @ApiOkResponse({ type: PreferenciasDto })
  verPreferencias(@TitularActual() titular: Titular): Promise<PreferenciasDto> {
    return this.avisos.verPreferencias(titular);
  }

  @Patch('preferencias')
  @ApiOperation({
    summary: 'Encender o apagar grupos de avisos',
    description:
      'Quien arrienda: PAGOS, URGENTE y VENCIMIENTOS. Quien vive ahí: PAGOS, ARREGLOS y CONTRATO. Las alertas dentro de la app no cambian.',
  })
  @ApiOkResponse({ type: PreferenciasDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o GRUPO_NO_APLICA.' })
  cambiarPreferencias(
    @TitularActual() titular: Titular,
    @Body() { preferencias }: CambiarPreferenciasDto,
  ): Promise<PreferenciasDto> {
    return this.avisos.cambiarPreferencias(titular, preferencias);
  }
}
