import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBody,
  ApiExtraModels,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { CompletarRegistroInquilinoDto } from './dto/completar-registro-inquilino.dto';
import { LoginInquilinoDto } from './dto/login-inquilino.dto';
import { RegistroInquilinoDto } from './dto/registro-inquilino.dto';
import { RequiereVerificacionDto, SesionInquilinoDto } from './dto/sesion.dto';
import { RespuestaValidarCodigoDto } from './dto/respuesta-validar-codigo.dto';
import { ValidarCodigoAccesoDto } from './dto/validar-codigo-acceso.dto';

@ApiTags('Autenticación de Inquilino')
@Controller('auth/inquilino')
export class InquilinoAuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('registro')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Crear una cuenta de inquilino sin cédula y sin código',
    description:
      'Entra al portal sin contratos; con un código (`POST /inquilino/contratos/vincular`) ve el suyo. Con proveedor de correo la respuesta es siempre la misma, tenga o no cuenta ese correo: si ya tiene, se le avisa a su dueño por correo.',
  })
  @ApiExtraModels(SesionInquilinoDto, RequiereVerificacionDto)
  @ApiResponse({
    status: HttpStatus.CREATED,
    description:
      'Sin proveedor de correo, la sesión. Con proveedor, `{ requiere_verificacion, correo }` sin token.',
    schema: {
      oneOf: [
        { $ref: getSchemaPath(SesionInquilinoDto) },
        { $ref: getSchemaPath(RequiereVerificacionDto) },
      ],
    },
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'VALIDACION (también si no acepta la política).',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'POLITICA_DESACTUALIZADA (`detalles.version` trae la vigente). Solo sin proveedor de correo: no fue posible completar el registro con esos datos.',
  })
  registrar(
    @Body() dto: RegistroInquilinoDto,
  ): Promise<SesionInquilinoDto | RequiereVerificacionDto> {
    return this.authService.registrarInquilino(dto);
  }

  @Post('validar-codigo')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Validar un código de acceso de inquilino' })
  @ApiBody({ type: ValidarCodigoAccesoDto })
  @ApiResponse({
    status: HttpStatus.OK,
    type: RespuestaValidarCodigoDto,
    description:
      'Código utilizable. Sin cuenta: datos del contrato para continuar el registro. Con cuenta: requiere_inicio_sesion (sin nombre).',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description:
      'Código de acceso no válido (inexistente, ya usado o de un contrato cancelado; no se distingue).',
  })
  validarCodigo(@Body() dto: ValidarCodigoAccesoDto, @Ip() ip: string) {
    return this.authService.validarCodigoAccesoInquilino(dto, ip);
  }

  @Post('completar-registro')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Completar el registro de un inquilino' })
  @ApiBody({ type: CompletarRegistroInquilinoDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Registro completado correctamente (sin proveedor de correo).',
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description:
      'Con proveedor de correo: cuenta creada y contrato vinculado, sin token. Responde { requiere_verificacion: true, correo } y envía el código de verificación.',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Código de acceso no válido o ya usado.',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'REQUIERE_INICIO_SESION (la persona ya tiene cuenta) o no fue posible completar el registro con esos datos (mensaje genérico; no revela si el correo existe), o POLITICA_DESACTUALIZADA si se envió la política.',
  })
  @ApiResponse({
    status: HttpStatus.TOO_MANY_REQUESTS,
    description:
      'DEMASIADOS_INTENTOS: 5 códigos no válidos seguidos bloquean 15 minutos.',
  })
  async completarRegistro(
    @Body() dto: CompletarRegistroInquilinoDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    const resultado = await this.authService.completarRegistroInquilino(
      dto,
      ip,
    );
    if ('requiere_verificacion' in resultado) {
      respuesta.status(HttpStatus.CREATED);
    }
    return resultado;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Iniciar sesión como inquilino' })
  @ApiBody({ type: LoginInquilinoDto })
  @ApiResponse({
    status: HttpStatus.OK,
    type: SesionInquilinoDto,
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
  iniciarSesion(@Body() dto: LoginInquilinoDto): Promise<SesionInquilinoDto> {
    return this.authService.iniciarSesionInquilino(dto);
  }
}
