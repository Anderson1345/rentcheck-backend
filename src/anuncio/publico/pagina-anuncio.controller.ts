import { Controller, Get, Logger, Param, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { PortalActivoGuard } from '../../portal/portal-activo';
import { cabecerasPublicas } from '../../recibo/verificacion-html';
import type { AnuncioPublicoDto } from '../dto/anuncio-publico.dto';
import {
  paginaAnuncio,
  paginaNoDisponible,
  paginaNoEsta,
  paginaYaSeArrendo,
} from './pagina-anuncio-html';
import { PaginaAnuncioService } from './pagina-anuncio.service';

/** Cuánto la guarda quien la pide: si el anuncio se pausa, la foto deja de salir pronto. */
const SEGUNDOS_DE_LA_FOTO = 300;

/** Solo de donde vienen las fotos de este anuncio. */
const origenesDe = ({ fotos }: AnuncioPublicoDto): string[] => [
  ...new Set(
    fotos
      .flatMap(({ url, miniatura_url }) => [url, miniatura_url])
      .flatMap((url) => (url ? [new URL(url).origin] : [])),
  ),
];

/**
 * La página pública de un anuncio (BK3 H3): la que abre el QR del letrero y la que se comparte. Sin cuenta, sin JavaScript
 * y fuera de Swagger. No escribe nada ni cuenta visitas. Muchos celulares salen a la red con la misma dirección: por eso el
 * límite es más alto que el de los recibos.
 */
@ApiExcludeController()
@Controller('a')
@UseGuards(PortalActivoGuard)
@Throttle({ default: { limit: 60, ttl: 60000 } })
export class PaginaAnuncioController {
  private readonly logger = new Logger(PaginaAnuncioController.name);

  constructor(private readonly paginas: PaginaAnuncioService) {}

  @Get(':codigo')
  async ver(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const visto = await this.paginas.leer(codigo);
    const enviar = (
      html: string,
      { estado = 200, imagenesDe = [] as string[] } = {},
    ) =>
      respuesta
        .status(estado)
        .set(cabecerasPublicas(false, imagenesDe))
        .type('text/html; charset=utf-8')
        .send(html);
    switch (visto.que) {
      case 'ANUNCIO':
        enviar(paginaAnuncio(visto.anuncio), {
          imagenesDe: origenesDe(visto.anuncio),
        });
        return;
      case 'SE_ARRENDO':
        enviar(paginaYaSeArrendo());
        return;
      case 'NO_DISPONIBLE':
        enviar(paginaNoDisponible());
        return;
      case 'NO_ESTA':
        enviar(paginaNoEsta(), { estado: 404 });
    }
  }

  /** Para la vista previa al compartir: una dirección fija, porque la firmada vence. */
  @Get(':codigo/foto')
  async foto(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const foto = await this.paginas.foto(codigo);
    if (!foto) {
      respuesta.status(404).set(cabecerasPublicas()).end();
      return;
    }
    respuesta
      .set(cabecerasPublicas())
      .set('Cache-Control', `public, max-age=${SEGUNDOS_DE_LA_FOTO}`)
      .type(foto.tipo);
    try {
      // Pasa por partes, sin quedar en memoria. Si quien la pidió se va, también se corta la lectura.
      await pipeline(foto.flujo, respuesta);
    } catch {
      this.logger.debug('Una foto de un anuncio no se envió completa.');
    }
  }
}
