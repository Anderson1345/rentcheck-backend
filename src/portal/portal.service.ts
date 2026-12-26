import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  armarAnuncioPublico,
  type FilaAnuncioPublico,
  rutasDelAnuncio,
  SELECT_ANUNCIO_PUBLICO,
} from '../anuncio/anuncio-publico';
import type { AnuncioPublicoDto } from '../anuncio/dto/anuncio-publico.dto';
import { visibilidadDe } from '../anuncio/visibilidad';
import { PrismaService } from '../prisma/prisma.service';
import { buscarIds } from './buscar';
import { seVeSql, TABLAS_DEL_ANUNCIO } from './busqueda-sql';
import { anuncioNoDisponible } from './codigo-anuncio.pipe';
import { DireccionesFirmadas } from './direcciones-firmadas';
import type { BuscarAnunciosDto } from './dto/filtros-portal.dto';
import type {
  AnuncioDetalleDto,
  ComparacionDto,
  ContigoDto,
  PaginaDeAnunciosDto,
  ZonasDto,
} from './dto/portal.dto';
import { YA_SE_ARRENDO, yaSeArrendo } from './ya-no-se-ve';
import { armarZonas, type LugarConAnuncios } from './zonas';

const POR_PAGINA = 20;

/** Buscar y comparar, sin cuenta (BK3 H4). */
@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly direcciones: DireccionesFirmadas,
  ) {}

  async buscar({
    orden = 'NUEVOS',
    cursor,
    ...filtros
  }: BuscarAnunciosDto): Promise<PaginaDeAnunciosDto> {
    const ahora = new Date();
    const { ids, cantidad, siguiente_cursor } = await buscarIds(
      this.prisma,
      { filtros, orden, cursor, limite: POR_PAGINA },
      ahora,
    );
    let mas_barato: AnuncioPublicoDto | null = null;
    if (cantidad === 0 && filtros.maximo_centavos) {
      // Con todo lo demás igual: así, subir el máximo hasta ahí sí encuentra algo.
      const barato = await buscarIds(
        this.prisma,
        {
          filtros: { ...filtros, maximo_centavos: null },
          orden: 'PRECIO',
          limite: 1,
        },
        ahora,
      );
      mas_barato = (await this.leer(barato.ids, ahora))[0] ?? null;
    }
    return {
      items: await this.leer(ids, ahora),
      cantidad,
      siguiente_cursor,
      mas_barato,
    };
  }

  async zonas(ciudad?: string): Promise<ZonasDto> {
    const lugares = await this.prisma.$queryRaw<LugarConAnuncios[]>`
      SELECT i.ciudad, i.localidad, i.barrio, count(*)::int AS anuncios
      FROM ${TABLAS_DEL_ANUNCIO}
      WHERE ${seVeSql(new Date())}
      GROUP BY i.ciudad, i.localidad, i.barrio`;
    return armarZonas(lugares, ciudad);
  }

  async detalle(
    codigo: string,
    inquilinoId: string | null,
  ): Promise<AnuncioDetalleDto> {
    const ahora = new Date();
    const fila = await this.prisma.anuncio.findUnique({
      where: { codigo },
      select: { ...SELECT_ANUNCIO_PUBLICO, id: true, motivo_cierre: true },
    });
    if (fila && yaSeArrendo(fila)) {
      throw new NotFoundException({
        codigo: 'ANUNCIO_ARRENDADO',
        mensaje: `${YA_SE_ARRENDO}.`,
      });
    }
    if (!fila || !visibilidadDe(fila, ahora).se_ve) throw anuncioNoDisponible();
    const [[anuncio], contigo] = await Promise.all([
      this.armar([fila], ahora),
      inquilinoId ? this.contigo(fila.id, inquilinoId) : null,
    ]);
    return { ...anuncio, contigo };
  }

  async comparar(a: string, b: string): Promise<ComparacionDto> {
    if (a === b) {
      throw new BadRequestException({
        codigo: 'ANUNCIOS_IGUALES',
        mensaje: 'Escoge dos anuncios distintos para comparar.',
      });
    }
    const ahora = new Date();
    const filas = await this.prisma.anuncio.findMany({
      where: { codigo: { in: [a, b] } },
      select: SELECT_ANUNCIO_PUBLICO,
    });
    const visibles = filas.filter((fila) => visibilidadDe(fila, ahora).se_ve);
    const deCodigo = (codigo: string) =>
      visibles.find((fila) => fila.codigo === codigo);
    const [deA, deB] = [deCodigo(a), deCodigo(b)];
    if (!deA || !deB) {
      throw anuncioNoDisponible([a, b].filter((codigo) => !deCodigo(codigo)));
    }
    const [uno, otro] = await this.armar([deA, deB], ahora, 1);
    return {
      a: uno,
      b: otro,
      diferencia_centavos: Math.abs(
        uno.al_mes.total_centavos - otro.al_mes.total_centavos,
      ),
    };
  }

  /** Los cuerpos públicos, en el mismo orden. Firma los archivos de todos de una sola vez. */
  async armar(
    filas: readonly FilaAnuncioPublico[],
    ahora: Date,
    maximoDeFotos?: number,
  ): Promise<AnuncioPublicoDto[]> {
    const urls = await this.direcciones.firmar(
      filas.flatMap((fila) => rutasDelAnuncio(fila, { maximoDeFotos })),
    );
    return filas.map((fila) =>
      armarAnuncioPublico(fila, (ruta) => urls.get(ruta) ?? null, {
        ahora,
        maximoDeFotos,
      }),
    );
  }

  private async leer(ids: string[], ahora: Date): Promise<AnuncioPublicoDto[]> {
    if (ids.length === 0) return [];
    const filas = await this.prisma.anuncio.findMany({
      where: { id: { in: ids } },
      select: { ...SELECT_ANUNCIO_PUBLICO, id: true },
    });
    const porId = new Map(filas.map((fila) => [fila.id, fila]));
    // Lo que dejó de verse entre las dos lecturas no sale: manda `visibilidadDe`.
    const visibles = ids.flatMap((id) => {
      const fila = porId.get(id);
      return fila && visibilidadDe(fila, ahora).se_ve ? [fila] : [];
    });
    return this.armar(visibles, ahora, 1);
  }

  private async contigo(
    anuncio_id: string,
    inquilino_id: string,
  ): Promise<ContigoDto> {
    const [guardados, conversacion] = await Promise.all([
      this.prisma.anuncioGuardado.count({
        where: { anuncio_id, inquilino_id },
      }),
      this.prisma.conversacion.findUnique({
        where: { anuncio_id_inquilino_id: { anuncio_id, inquilino_id } },
        select: { id: true },
      }),
    ]);
    return {
      guardado: guardados > 0,
      conversacion_id: conversacion?.id ?? null,
    };
  }
}
