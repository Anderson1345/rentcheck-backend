import { Body, Controller, Get, Param, Post, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { RespuestaEnlace } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { MAXIMO_TEXTO_VERSION } from '../pago/desacuerdo/dto';
import { cabecerasPublicas } from '../recibo/verificacion-html';
import {
  type Correccion,
  paginaEnlace,
  paginaEnlaceNoDisponible,
  paginaPdfNoDisponible,
} from './enlace-html';
import { PaginaEnlaceService } from './pagina-enlace.service';

function enviar(
  respuesta: Response,
  estado: number,
  html: string,
  conFormulario = false,
): void {
  respuesta
    .status(estado)
    .set(cabecerasPublicas(conFormulario))
    .type('text/html; charset=utf-8')
    .send(html);
}

/** Lo que llega del formulario. El navegador manda los saltos de línea como CRLF. */
function textoDe(valor: unknown): string {
  return typeof valor === 'string'
    ? valor.replace(/\r\n?/g, '\n').replaceAll('\0', '').trim()
    : '';
}

function respuestaDe(valor: unknown): RespuestaEnlace | null {
  return valor === 'ESTA_BIEN' || valor === 'NO_FUE_ASI' ? valor : null;
}

/**
 * Las páginas de los enlaces privados (BK1 F4). SIN autenticación y fuera de Swagger. Un código que no sirve, por lo
 * que sea, da siempre la misma página y el mismo 404.
 */
@ApiExcludeController()
@Controller('e')
export class PaginaEnlaceController {
  constructor(private readonly paginas: PaginaEnlaceService) {}

  @Get(':codigo')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async ver(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    await this.mostrar(codigo, respuesta, 200);
  }

  private async mostrar(
    codigo: string,
    respuesta: Response,
    estado: number,
    correccion?: Correccion,
  ): Promise<void> {
    const datos = await this.paginas.leer(codigo);
    if (!datos) {
      enviar(respuesta, 404, paginaEnlaceNoDisponible());
      return;
    }
    enviar(
      respuesta,
      estado,
      paginaEnlace(datos, correccion),
      datos.admite_respuesta,
    );
  }

  @Get(':codigo/recibo.pdf')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async pdf(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const recibo = await this.paginas.pdf(codigo);
    if (!recibo) {
      enviar(respuesta, 404, paginaEnlaceNoDisponible());
      return;
    }
    if (!recibo.archivo) {
      enviar(respuesta, 503, paginaPdfNoDisponible());
      return;
    }
    respuesta
      .set(cabecerasPublicas())
      .set('Content-Disposition', `attachment; filename="${recibo.nombre}"`)
      .type('application/pdf')
      .send(recibo.archivo);
  }

  @Post(':codigo')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async responder(
    @Param('codigo') codigo: string,
    @Body() cuerpo: Record<string, unknown> | undefined,
    @Res() respuesta: Response,
  ): Promise<void> {
    if (!(await this.paginas.esParaResponder(codigo))) {
      enviar(respuesta, 404, paginaEnlaceNoDisponible());
      return;
    }
    const escogida = respuestaDe(cuerpo?.respuesta);
    const texto = textoDe(cuerpo?.texto);
    if (!escogida || texto.length > MAXIMO_TEXTO_VERSION) {
      await this.mostrar(codigo, respuesta, 400, {
        mensaje: escogida
          ? `El texto es muy largo: máximo ${MAXIMO_TEXTO_VERSION} caracteres.`
          : 'Escoge una de las dos respuestas.',
        texto,
      });
      return;
    }
    await this.paginas.responder(codigo, escogida, texto || undefined);
    // Volver a abrirla, y no mostrar aquí el resultado: así actualizar la página no reenvía el formulario.
    respuesta.set(cabecerasPublicas(true)).redirect(303, `/e/${codigo}`);
  }
}
