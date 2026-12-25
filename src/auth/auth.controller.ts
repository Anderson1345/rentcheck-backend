import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginArrendadorDto } from './dto/login-arrendador.dto';
import { RegistroArrendadorDto } from './dto/registro-arrendador.dto';
import { SesionArrendadorDto } from './dto/sesion.dto';

@ApiTags('Autenticación de Arrendador')
@Controller('auth/arrendador')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('registro')
  @ApiOperation({ summary: 'Registrar un Arrendador' })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description:
      'Arrendador registrado correctamente (con token). Con proveedor de correo responde { requiere_verificacion: true, correo } SIN token y envía el código de verificación.',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'No fue posible completar el registro con esos datos (mensaje genérico; no revela si el correo existe), o POLITICA_DESACTUALIZADA si se envió la política.',
  })
  registrar(@Body() dto: RegistroArrendadorDto) {
    return this.authService.registrarArrendador(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Iniciar sesión como Arrendador' })
  @ApiResponse({
    status: HttpStatus.OK,
    type: SesionArrendadorDto,
    description: 'Inicio de sesión correcto.',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Credenciales inválidas.',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description:
      'CORREO_NO_VERIFICADO: con proveedor de correo, credenciales correctas pero el correo no está verificado (sin token).',
  })
  iniciarSesion(@Body() dto: LoginArrendadorDto): Promise<SesionArrendadorDto> {
    return this.authService.iniciarSesionArrendador(dto);
  }
}
