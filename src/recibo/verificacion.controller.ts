import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ReciboService } from './recibo.service';
import { paginaVerificacion } from './verificacion-html';

/**
 * Cabeceras de la página pública: sin caché, sin indexar, sin referente, sin scripts ni recursos
 * externos (solo estilos en línea) y sin poder incrustarse en otro sitio.
 */
const CABECERAS_PUBLICAS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/**
 * Página pública de verificación de recibos (N1-B1): la que abre el código QR. SIN autenticación (no
 * declara guards) y fuera de Swagger. Un código con formato inválido y uno inexistente dan la MISMA
 * respuesta 404, sin enumeración ni eco de la entrada.
 */
@ApiExcludeController()
@Controller('verificar')
export class VerificacionController {
  constructor(private readonly recibos: ReciboService) {}

  @Get('recibo/:codigo')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async verificarRecibo(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const resultado = await this.recibos.verificar(codigo);
    respuesta
      .status(resultado === null ? 404 : 200)
      .set(CABECERAS_PUBLICAS)
      .type('text/html; charset=utf-8')
      .send(paginaVerificacion(resultado));
  }
}
