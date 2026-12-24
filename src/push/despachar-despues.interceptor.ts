import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DespachoService } from './despacho.service';

const SOLO_LEEN = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Cuando ya salió la respuesta de una petición que pudo cambiar algo, manda los avisos pendientes. */
@Injectable()
export class DespacharDespuesInterceptor implements NestInterceptor {
  constructor(private readonly despacho: DespachoService) {}

  intercept(contexto: ExecutionContext, siguiente: CallHandler) {
    if (contexto.getType() === 'http' && this.despacho.disponible()) {
      const http = contexto.switchToHttp();
      const respuesta = http.getResponse<Response>();
      if (!SOLO_LEEN.has(http.getRequest<Request>().method)) {
        respuesta.once('finish', () => {
          if (respuesta.statusCode < 400) this.despacho.despacharLuego();
        });
      }
    }
    return siguiente.handle();
  }
}
