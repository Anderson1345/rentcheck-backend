import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { MedioAceptacionPolitica } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SesionService } from '../auth/sesion.service';
import { TitularActual } from '../auth/titular-actual.decorator';
import {
  exigirVersionVigente,
  registrarAceptacion,
  type Titular,
} from '../legal/aceptacion-politica';
import { VERSION_POLITICA } from '../legal/politica';
import { PrismaService } from '../prisma/prisma.service';
import { BajaService } from './baja.service';
import {
  AceptarPoliticaDto,
  BajaDto,
  CuentaCerradaDto,
  PoliticaAceptadaDto,
  SesionNuevaDto,
} from './dto/cuenta.dto';
import { MisDatosDto } from './dto/mis-datos.dto';
import { MisDatosService } from './mis-datos.service';

/** Lo que cada persona puede hacer con su cuenta y sus datos, sea quien arrienda o quien vive ahí (BK1 F5, B-46). */
@ApiTags('Mi cuenta')
@Controller('cuenta')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'Falta el token, venció, se cerró su sesión o la cuenta.',
})
export class CuentaController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sesiones: SesionService,
    private readonly baja: BajaService,
    private readonly misDatos: MisDatosService,
  ) {}

  @Post('politica/aceptar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Aceptar la política de datos vigente',
    description: 'Aceptar otra vez la misma versión conserva la primera fecha.',
  })
  @ApiOkResponse({ type: PoliticaAceptadaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiConflictResponse({
    description:
      'POLITICA_DESACTUALIZADA: esa no es la versión vigente (`detalles.version`).',
  })
  async aceptar(
    @TitularActual() titular: Titular,
    @Body() dto: AceptarPoliticaDto,
  ): Promise<PoliticaAceptadaDto> {
    exigirVersionVigente(dto.version);
    await registrarAceptacion(
      this.prisma,
      titular,
      MedioAceptacionPolitica.APP,
    );
    return { version: VERSION_POLITICA, requiere_aceptar_politica: false };
  }

  @Get('mis-datos')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Todo lo que RentCheck tiene de esta persona' })
  @ApiOkResponse({ type: MisDatosDto })
  verMisDatos(@TitularActual() titular: Titular): Promise<MisDatosDto> {
    return this.misDatos.de(titular);
  }

  @Post('cerrar-sesiones')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cerrar la sesión en todos los dispositivos',
    description:
      'Los tokens emitidos antes dejan de servir, también el de esta petición. Devuelve uno nuevo para seguir en este dispositivo; quien quiera salir del todo lo descarta. Los avisos al celular se apagan en todos: la app registra otra vez este.',
  })
  @ApiOkResponse({ type: SesionNuevaDto })
  async cerrarSesiones(
    @TitularActual() titular: Titular,
  ): Promise<SesionNuevaDto> {
    return { access_token: await this.sesiones.cerrarTodas(titular) };
  }

  @Post('baja')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Cerrar la cuenta y borrar los datos personales',
    description:
      'Borra nombre, correo, teléfono, cédula, contraseña y foto de la cédula de la cuenta. Conserva contratos, pagos, recibos, el registro de cambios y los PDF. No se puede deshacer. Quien vive en arriendo puede hacerlo con un contrato activo (se le avisa a quien arrienda); quien arrienda, no. Lo del portal se cierra primero: los anuncios se quitan, las conversaciones se cierran, las visitas se cancelan y se borran los mensajes que escribió, lo que guardó y a quién bloqueó.',
  })
  @ApiOkResponse({ type: CuentaCerradaDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION (también sin `entiendo`).',
  })
  @ApiForbiddenResponse({ description: 'CONTRASENA_INCORRECTA.' })
  @ApiConflictResponse({
    description:
      'TIENE_CONTRATOS_VIGENTES (solo quien arrienda): `detalles.contratos` trae id, unidad y estado de cada uno.',
  })
  @ApiTooManyRequestsResponse({
    description: 'DEMASIADOS_INTENTOS: cinco contraseñas equivocadas seguidas.',
  })
  @ApiServiceUnavailableResponse({
    description:
      'DOCUMENTOS_SIN_GENERAR: no se pudo hacer un recibo o documento que faltaba. La cuenta sigue abierta. CUENTA_OCUPADA: algo se estaba guardando a la vez; se puede intentar de nuevo.',
  })
  darDeBaja(
    @TitularActual() titular: Titular,
    @Body() dto: BajaDto,
  ): Promise<CuentaCerradaDto> {
    return this.baja.cerrar(titular, dto.contrasena);
  }
}
