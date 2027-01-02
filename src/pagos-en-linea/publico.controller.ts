import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { cabecerasPublicas } from '../recibo/verificacion-html';
import { EventoPagoService } from './evento.service';
import {
  paginaDePrueba,
  paginaDeRegreso,
  paginaNoDisponible,
} from './pagina-de-prueba';
import { PaginaDePruebaService } from './pagina-de-prueba.service';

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

/** La página de la pasarela de mentira. SIN sesión, sin JavaScript y fuera de Swagger. Un `GET` no escribe nada. */
@ApiExcludeController()
@Controller('pago-de-prueba')
export class PaginaDePruebaController {
  constructor(private readonly paginas: PaginaDePruebaService) {}

  /** A donde se vuelve al terminar, aquí y en Wompi. Lo que traiga la dirección no se lee: no prueba nada. */
  @Get()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  regreso(@Res() respuesta: Response): void {
    enviar(respuesta, 200, paginaDeRegreso());
  }

  @Get(':referencia')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async ver(
    @Param('referencia') referencia: string,
    @Query('codigo') codigo: unknown,
    @Res() respuesta: Response,
  ): Promise<void> {
    const pago = await this.paginas.leer(referencia, codigo);
    if (!pago) {
      enviar(respuesta, 404, paginaNoDisponible());
      return;
    }
    enviar(respuesta, 200, paginaDePrueba(pago), true);
  }

  @Post(':referencia')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async terminar(
    @Param('referencia') referencia: string,
    @Body() cuerpo: Record<string, unknown> | undefined,
    @Res() respuesta: Response,
  ): Promise<void> {
    const pago = await this.paginas.leer(referencia, cuerpo?.codigo);
    if (!pago) {
      enviar(respuesta, 404, paginaNoDisponible());
      return;
    }
    const resultado = cuerpo?.resultado;
    if (resultado !== 'APROBADO' && resultado !== 'RECHAZADO') {
      enviar(
        respuesta,
        400,
        paginaDePrueba(pago, 'Escoge una de las dos opciones.'),
        true,
      );
      return;
    }
    await this.paginas.terminar(pago, resultado);
    respuesta.set(cabecerasPublicas(true)).redirect(303, '/pago-de-prueba');
  }
}

/**
 * El aviso de la pasarela de prueba. Contesta siempre lo mismo, sirva o no: por aquí no se averigua nada. Solo si es bueno y no se
 * pudo procesar contesta 503, para que lo repitan: así no se pierde un reverso.
 */
@ApiExcludeController()
@Controller('pagos-en-linea')
export class EventoPagoController {
  constructor(private readonly eventos: EventoPagoService) {}

  @Post('evento')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  async recibir(
    @Body() cuerpo: unknown,
    @Headers('x-event-checksum') firma: unknown,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<{ recibido: boolean }> {
    const recibido = await this.eventos.recibir(cuerpo, firma);
    if (!recibido) respuesta.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { recibido };
  }
}
