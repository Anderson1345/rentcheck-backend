import {
  BadRequestException,
  Body,
  Controller,
  createParamDecorator,
  ExecutionContext,
  HttpCode,
  HttpStatus,
  Injectable,
  PipeTransform,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { JwtAuthGuard } from '../auth/auth.module';
import { AsistenteService, type CuerpoMensaje } from './asistente.service';
import {
  MensajeAsistenteDto,
  RespuestaAsistenteDto,
} from './mensaje-asistente.dto';
import type { IdsDelToken } from './resolver-rol';

interface RequestConUsuario {
  user?: { arrendadorId?: string; inquilinoId?: string };
}

/** Los ids del token (nunca del cuerpo): quien llama y con qué roles. */
const IdsDelTokenActual = createParamDecorator(
  (_data: unknown, context: ExecutionContext): IdsDelToken => {
    const usuario = context.switchToHttp().getRequest<RequestConUsuario>().user;
    return {
      arrendadorId: usuario?.arrendadorId,
      inquilinoId: usuario?.inquilinoId,
    };
  },
);

function aplanar(errores: ValidationError[]): string[] {
  return errores.flatMap((e) => [
    ...Object.values(e.constraints ?? {}),
    ...(e.children?.length ? aplanar(e.children) : []),
  ]);
}

/**
 * Valida el cuerpo con `whitelist` Y `forbidNonWhitelisted`: un campo de más es 400 (el ValidationPipe global
 * solo recorta sin avisar). El parámetro del controlador se declara con un tipo que no es clase para que el
 * pipe global no lo procese antes.
 */
@Injectable()
export class CuerpoEstrictoPipe implements PipeTransform<
  unknown,
  Promise<CuerpoMensaje>
> {
  async transform(valor: unknown): Promise<CuerpoMensaje> {
    const invalido = (detalles: string[]) =>
      new BadRequestException({
        codigo: 'VALIDACION',
        mensaje: 'Los datos enviados no son válidos.',
        detalles,
      });
    if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
      throw invalido(['El cuerpo debe ser un objeto JSON.']);
    }
    const dto = plainToInstance(MensajeAsistenteDto, valor);
    const errores = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    if (errores.length > 0) throw invalido(aplanar(errores));
    return dto;
  }
}

@ApiTags('Asistente')
@Controller('asistente')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AsistenteController {
  constructor(private readonly asistente: AsistenteService) {}

  @Post('mensaje')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Enviar un mensaje al asistente',
    description:
      'El asistente consulta las herramientas de SOLO LECTURA de tu rol (el rol y tus ids salen del token) y redacta una respuesta breve. Las cifras de dinero las calcula el servidor; el modelo solo las copia. Devuelve además botones (acciones) que la persona ejecuta en la app con los endpoints de siempre: el asistente nunca aprueba pagos ni cambia nada. Puede traer un `borrador` (contrato, cobros o arreglo): una propuesta sin guardar que la persona revisa y confirma en la app con esos mismos endpoints; lo que falta viene en null o en `faltantes`. Cada paso gasta cuota de IA (hasta 4 llamadas por mensaje). No guarda la conversación: la app reenvía el historial (hasta 10 turnos).',
  })
  @ApiBody({ type: MensajeAsistenteDto })
  @ApiOkResponse({ type: RespuestaAsistenteDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION (cuerpo inválido, campos de más, historial de más de 10) o ROL_REQUERIDO (sesión con dos roles sin `rol`, o un `rol` que el token no tiene).',
  })
  @ApiUnauthorizedResponse({
    description: 'Falta el token o está vencido.',
  })
  @ApiForbiddenResponse({
    description: 'La sesión no tiene un rol que pueda usar el asistente.',
  })
  @ApiResponse({
    status: HttpStatus.TOO_MANY_REQUESTS,
    description:
      'IA_CUOTA_AGOTADA (se acabó la cuota diaria PROPIA de IA), IA_PROVEEDOR_OCUPADO (el proveedor de IA limitó el ritmo y la espera acotada no alcanzó: reintentar en unos segundos; `detalles.reintentar_en_segundos` si el proveedor lo informó) o demasiadas solicitudes (20 por minuto).',
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description:
      'IA_NO_DISPONIBLE: la IA está apagada (IA_PROVEEDOR sin definir) o el proveedor falló.',
  })
  mensaje(
    @Body(CuerpoEstrictoPipe) cuerpo: CuerpoMensaje,
    @IdsDelTokenActual() ids: IdsDelToken,
  ): Promise<RespuestaAsistenteDto> {
    return this.asistente.responder(cuerpo, ids);
  }
}
