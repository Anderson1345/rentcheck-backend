import { Injectable, Logger } from '@nestjs/common';
import { MotivoCierreAnuncio, type Prisma } from '@prisma/client';
import type { Readable } from 'node:stream';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { extensionDeRuta } from '../../common/extension-de-ruta.util';
import { PrismaService } from '../../prisma/prisma.service';
import { SELECT_ANUNCIO_PUBLICO } from '../anuncio-publico';
import type { AnuncioPublicoDto } from '../dto/anuncio-publico.dto';
import { fotosQueSalen, visibilidadDe } from '../visibilidad';
import { codigoDeAnuncio } from './codigo-de-anuncio';
import { CuerpoDelAnuncio } from './cuerpo-del-anuncio.service';

export type LoQueSeMuestra =
  | { que: 'NO_ESTA' | 'SE_ARRENDO' | 'NO_DISPONIBLE' }
  | { que: 'ANUNCIO'; anuncio: AnuncioPublicoDto };

const SELECT_DE_PAGINA = {
  ...SELECT_ANUNCIO_PUBLICO,
  motivo_cierre: true,
} as const satisfies Prisma.AnuncioSelect;
type FilaDePagina = Prisma.AnuncioGetPayload<{
  select: typeof SELECT_DE_PAGINA;
}>;

const TIPO_POR_EXTENSION: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** Lo que lee la página pública (BK3 H3). Nada de aquí escribe. */
@Injectable()
export class PaginaAnuncioService {
  private readonly logger = new Logger(PaginaAnuncioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly cuerpos: CuerpoDelAnuncio,
  ) {}

  async leer(codigo: string): Promise<LoQueSeMuestra> {
    const fila = await this.buscar(codigo);
    if (!fila) return { que: 'NO_ESTA' };
    const ahora = new Date();
    // Uno que se quitó o se cerró por reportes no se arrendó: decirlo sería falso.
    if (fila.motivo_cierre === MotivoCierreAnuncio.SE_ARRENDO) {
      return { que: 'SE_ARRENDO' };
    }
    if (!visibilidadDe(fila, ahora).se_ve) return { que: 'NO_DISPONIBLE' };
    const [anuncio] = await this.cuerpos.armar([fila], { ahora });
    return { que: 'ANUNCIO', anuncio };
  }

  /** La primera foto, de la pequeña si se puede leer. Null si el anuncio no se ve o el archivo no está. */
  async foto(
    codigo: string,
  ): Promise<{ tipo: string; flujo: Readable } | null> {
    const fila = await this.buscar(codigo);
    if (!fila || !visibilidadDe(fila, new Date()).se_ve) return null;
    const [{ ruta, miniatura_ruta }] = fotosQueSalen(fila.unidad);
    for (const cual of miniatura_ruta ? [miniatura_ruta, ruta] : [ruta]) {
      try {
        return {
          tipo:
            TIPO_POR_EXTENSION[extensionDeRuta(cual) ?? ''] ??
            'application/octet-stream',
          flujo: await this.almacenamiento.flujoDeArchivo(cual),
        };
      } catch {
        this.logger.warn(
          `No se pudo leer una foto del anuncio ${fila.codigo}.`,
        );
      }
    }
    return null;
  }

  private async buscar(texto: string): Promise<FilaDePagina | null> {
    const codigo = codigoDeAnuncio(texto);
    return (
      (codigo &&
        this.prisma.anuncio.findUnique({
          where: { codigo },
          select: SELECT_DE_PAGINA,
        })) ||
      null
    );
  }
}
