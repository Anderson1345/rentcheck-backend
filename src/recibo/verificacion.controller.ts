import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { PazYSalvoService } from './paz-y-salvo.service';
import { ReciboService } from './recibo.service';
import {
  cabecerasPublicas,
  paginaVerificacion,
  paginaVerificacionPazYSalvo,
} from './verificacion-html';

/**
 * Páginas públicas de verificación (las que abren los códigos QR): recibos (N1-B1) y paz y salvo (N1-B2).
 * SIN autenticación (no declaran guards) y fuera de Swagger. Un código con formato inválido, uno
 * inexistente y uno de OTRO tipo de documento dan la MISMA respuesta 404, sin enumeración ni eco de la
 * entrada.
 */
@ApiExcludeController()
@Controller('verificar')
export class VerificacionController {
  constructor(
    private readonly recibos: ReciboService,
    private readonly pazYSalvo: PazYSalvoService,
  ) {}

  @Get('recibo/:codigo')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async verificarRecibo(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const resultado = await this.recibos.verificar(codigo);
    respuesta
      .status(resultado === null ? 404 : 200)
      .set(cabecerasPublicas())
      .type('text/html; charset=utf-8')
      .send(paginaVerificacion(resultado));
  }

  @Get('paz-y-salvo/:codigo')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async verificarPazYSalvo(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const resultado = await this.pazYSalvo.verificar(codigo);
    respuesta
      .status(resultado === null ? 404 : 200)
      .set(cabecerasPublicas())
      .type('text/html; charset=utf-8')
      .send(paginaVerificacionPazYSalvo(resultado));
  }
}
