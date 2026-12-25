import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { paginaEnlaceNoDisponible } from '../enlace/enlace-html';
import { cabecerasPublicas } from '../recibo/verificacion-html';
import { paginaInvitacion, PREFIJO_CASILLA } from './invitacion-html';
import { PaginaInvitacionService } from './pagina-invitacion.service';

/** Qué pagos mostraba la página y cuáles se marcaron. */
function casillasDe(cuerpo: Record<string, unknown> = {}) {
  const { vistos } = cuerpo;
  return {
    vistas: typeof vistos === 'string' ? vistos.split(',') : [],
    marcadas: Object.keys(cuerpo)
      .filter((campo) => campo.startsWith(PREFIJO_CASILLA))
      .map((campo) => campo.slice(PREFIJO_CASILLA.length)),
  };
}

/**
 * La invitación a quien arrienda (BK2 G7). SIN autenticación y fuera de Swagger. Un código que no sirve, por lo que sea,
 * da siempre la misma página y el mismo 404.
 */
@ApiExcludeController()
@Controller('i')
export class PaginaInvitacionController {
  constructor(private readonly paginas: PaginaInvitacionService) {}

  @Get(':codigo')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async ver(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const datos = await this.paginas.leer(codigo);
    respuesta
      .status(datos ? 200 : 404)
      .set(cabecerasPublicas(datos !== null && !datos.respondida_en))
      .type('text/html; charset=utf-8')
      .send(datos ? paginaInvitacion(datos) : paginaEnlaceNoDisponible());
  }

  @Post(':codigo')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async responder(
    @Param('codigo') codigo: string,
    @Body() cuerpo: Record<string, unknown> | undefined,
    @Res() respuesta: Response,
  ): Promise<void> {
    if (!(await this.paginas.responder(codigo, casillasDe(cuerpo)))) {
      respuesta
        .status(404)
        .set(cabecerasPublicas())
        .type('text/html; charset=utf-8')
        .send(paginaEnlaceNoDisponible());
      return;
    }
    // Volver a abrirla, y no mostrar aquí el resultado: así actualizar la página no reenvía el formulario.
    respuesta.set(cabecerasPublicas(true)).redirect(303, `/i/${codigo}`);
  }
}
