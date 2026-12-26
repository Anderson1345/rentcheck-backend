import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  armarAnuncioPublico,
  SELECT_ANUNCIO_PUBLICO,
} from '../anuncio/anuncio-publico';
import { CuerpoDelAnuncio } from '../anuncio/publico/cuerpo-del-anuncio.service';
import { visibilidadDe } from '../anuncio/visibilidad';
import { PrismaService } from '../prisma/prisma.service';
import { anuncioNoDisponible } from './codigo-anuncio.pipe';
import type { AnuncioGuardadoDto, EstadoGuardado } from './dto/portal.dto';
import { NO_DISPONIBLE, YA_SE_ARRENDO, yaSeArrendo } from './ya-no-se-ve';

export const MAXIMO_GUARDADOS = 100;

const AVISO: Record<EstadoGuardado, string | null> = {
  VISIBLE: null,
  YA_SE_ARRENDO,
  NO_DISPONIBLE,
};

/** Los anuncios que alguien guardó (BK3 H4). Quien publicó no sabe quién los guardó. */
@Injectable()
export class GuardadosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cuerpos: CuerpoDelAnuncio,
  ) {}

  /** Guardar dos veces deja uno. Uno que ya no se ve no se puede guardar, pero el que ya estaba sigue. */
  async guardar(inquilinoId: string, codigo: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // De a una petición por persona: así el máximo es de verdad, y si cierra la cuenta a la vez no queda nada suelto.
      const [cuenta] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
        SELECT baja_en FROM "Inquilino" WHERE id = ${inquilinoId}::uuid FOR NO KEY UPDATE`;
      if (!cuenta || cuenta.baja_en !== null) throw new NotFoundException();
      // Que nadie elimine la unidad, y con ella el anuncio, mientras se guarda.
      await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE codigo = ${codigo} FOR KEY SHARE`;
      const anuncio = await tx.anuncio.findUnique({
        where: { codigo },
        select: {
          ...SELECT_ANUNCIO_PUBLICO,
          id: true,
          guardados: {
            where: { inquilino_id: inquilinoId },
            select: { id: true },
          },
        },
      });
      if (!anuncio) throw anuncioNoDisponible();
      if (anuncio.guardados.length > 0) return;
      if (!visibilidadDe(anuncio, new Date()).se_ve) {
        throw anuncioNoDisponible();
      }
      const guardados = await tx.anuncioGuardado.count({
        where: { inquilino_id: inquilinoId },
      });
      if (guardados >= MAXIMO_GUARDADOS) {
        throw new ConflictException({
          codigo: 'MAXIMO_DE_GUARDADOS',
          mensaje: `Puedes guardar hasta ${MAXIMO_GUARDADOS} anuncios. Quita alguno para guardar este.`,
          detalles: { maximo: MAXIMO_GUARDADOS },
        });
      }
      await tx.anuncioGuardado.create({
        data: { inquilino_id: inquilinoId, anuncio_id: anuncio.id },
      });
    });
  }

  /** Quitar uno que no estaba no es un error. */
  async quitar(inquilinoId: string, codigo: string): Promise<void> {
    await this.prisma.anuncioGuardado.deleteMany({
      where: { inquilino_id: inquilinoId, anuncio: { codigo } },
    });
  }

  /** El último guardado, primero. */
  async listar(inquilinoId: string): Promise<AnuncioGuardadoDto[]> {
    const ahora = new Date();
    const guardados = await this.prisma.anuncioGuardado.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: [{ creado_en: 'desc' }, { id: 'asc' }],
      take: MAXIMO_GUARDADOS,
      select: {
        creado_en: true,
        anuncio: { select: { ...SELECT_ANUNCIO_PUBLICO, motivo_cierre: true } },
      },
    });
    const visibles = guardados
      .map(({ anuncio }) => anuncio)
      .filter((anuncio) => visibilidadDe(anuncio, ahora).se_ve);
    const cuerpos = new Map(
      (await this.cuerpos.armar(visibles, { ahora, maximoDeFotos: 1 })).map(
        (c) => [c.codigo, c],
      ),
    );
    return guardados.map(({ creado_en, anuncio }) => {
      const cuerpo = cuerpos.get(anuncio.codigo) ?? null;
      const estado: EstadoGuardado = cuerpo
        ? 'VISIBLE'
        : yaSeArrendo(anuncio)
          ? 'YA_SE_ARRENDO'
          : 'NO_DISPONIBLE';
      // De uno que ya no se ve, solo lo que sirve para reconocerlo: ni fotos ni precio, que ya no son públicos.
      const { codigo, titulo, tipo, ciudad, localidad, barrio } =
        cuerpo ?? armarAnuncioPublico(anuncio, () => null, { ahora });
      return {
        codigo,
        guardado_en: creado_en,
        estado,
        aviso: AVISO[estado],
        titulo,
        tipo,
        ciudad,
        localidad,
        barrio,
        anuncio: cuerpo,
      };
    });
  }
}
