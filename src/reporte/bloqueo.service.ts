import { Injectable, NotFoundException } from '@nestjs/common';
import { RolSolicitante } from '@prisma/client';
import type { QuienMira } from '../common/quien-mira';
import { PrismaService } from '../prisma/prisma.service';
import { bloqueosDe, losQuePuso } from './bloqueos-propios';
import type { BloqueoDto, BloqueoPropioDto } from './dto/bloqueo.dto';
import { anuncioPorCodigo } from './reporte.service';

interface LosDos {
  arrendador_id: string;
  inquilino_id: string;
}

/**
 * Bloquear a alguien (BK3 H3). Es entre dos personas y vale en todas sus conversaciones; se nombra por una de ellas porque
 * ninguna conoce el id de la otra. No deja aviso ni hecho: quien fue bloqueado no se entera.
 */
@Injectable()
export class BloqueoService {
  constructor(private readonly prisma: PrismaService) {}

  async porConversacion(
    conversacionId: string,
    rol: RolSolicitante,
    yo: string,
    bloquear: boolean,
  ): Promise<BloqueoDto> {
    const conversacion = await this.prisma.conversacion.findFirst({
      where: {
        id: conversacionId,
        ...(rol === RolSolicitante.ARRENDADOR
          ? { anuncio: { arrendador_id: yo } }
          : { inquilino_id: yo }),
      },
      select: {
        inquilino_id: true,
        anuncio: { select: { arrendador_id: true } },
      },
    });
    if (!conversacion) {
      throw new NotFoundException('Conversación no encontrada');
    }
    return this.dejar(
      {
        arrendador_id: conversacion.anuncio.arrendador_id,
        inquilino_id: conversacion.inquilino_id,
      },
      rol,
      bloquear,
    );
  }

  /** Quien busca, desde el anuncio, aunque no haya preguntado. */
  async porAnuncio(
    codigo: string,
    inquilinoId: string,
    bloquear: boolean,
  ): Promise<BloqueoDto> {
    const { arrendador_id } = await anuncioPorCodigo(this.prisma, codigo);
    return this.dejar(
      { arrendador_id, inquilino_id: inquilinoId },
      RolSolicitante.INQUILINO,
      bloquear,
    );
  }

  /** Los que puso esta persona. Sirve para quitar uno cuando la conversación ya no está. */
  async listar(quien: QuienMira): Promise<BloqueoPropioDto[]> {
    const bloqueos = await bloqueosDe(this.prisma, quien);
    if (bloqueos.length === 0) return [];
    const { rol, id: yo } = quien;
    const esQuienArrienda = rol === RolSolicitante.ARRENDADOR;
    const conversaciones = await this.prisma.conversacion.findMany({
      where: esQuienArrienda
        ? {
            anuncio: { arrendador_id: yo },
            inquilino_id: { in: bloqueos.map((b) => b.inquilino_id) },
          }
        : {
            inquilino_id: yo,
            anuncio: {
              arrendador_id: { in: bloqueos.map((b) => b.arrendador_id) },
            },
          },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        inquilino_id: true,
        anuncio: { select: { arrendador_id: true } },
      },
    });
    // La última que se pone es la que queda.
    const ultima = new Map(
      conversaciones.map(({ id, inquilino_id, anuncio }) => [
        esQuienArrienda ? inquilino_id : anuncio.arrendador_id,
        id,
      ]),
    );
    return bloqueos.map(
      ({ id, nombre, desde, arrendador_id, inquilino_id }) => ({
        id,
        nombre,
        desde,
        conversacion_id:
          ultima.get(esQuienArrienda ? inquilino_id : arrendador_id) ?? null,
      }),
    );
  }

  /** El que no existe, el ajeno y el que puso la otra persona dan el mismo 404. */
  async quitar(id: string, quien: QuienMira): Promise<BloqueoDto> {
    const { count } = await this.prisma.bloqueo.deleteMany({
      where: { id, ...losQuePuso(quien) },
    });
    if (count === 0) throw new NotFoundException('Bloqueo no encontrado');
    return { bloqueado: false };
  }

  /** Bloquear dos veces deja uno; quitar el que no hay no es un error. */
  private async dejar(
    dos: LosDos,
    bloqueado_por: RolSolicitante,
    bloqueado: boolean,
  ): Promise<BloqueoDto> {
    if (!bloqueado) {
      await this.prisma.bloqueo.deleteMany({
        where: { ...dos, bloqueado_por },
      });
      return { bloqueado };
    }
    await this.prisma.$transaction(async (tx) => {
      // Las cuentas primero, como quien escribe. Con la propia ya cerrada no se deja nada nuevo.
      const [quienArrienda] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
        SELECT baja_en FROM "Arrendador" WHERE id = ${dos.arrendador_id}::uuid FOR KEY SHARE`;
      // Espera a la pregunta que esa persona esté haciendo: todavía no hay conversación que bloquear.
      const [quienBusca] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
        SELECT baja_en FROM "Inquilino" WHERE id = ${dos.inquilino_id}::uuid FOR NO KEY UPDATE`;
      const yo =
        bloqueado_por === RolSolicitante.ARRENDADOR
          ? quienArrienda
          : quienBusca;
      if (yo?.baja_en !== null) throw new NotFoundException();
      // Espera al mensaje que se esté escribiendo entre los dos: después de responder, no entra ninguno.
      await tx.$queryRaw`
        SELECT c.id FROM "Conversacion" c
        JOIN "Anuncio" a ON a.id = c.anuncio_id
        WHERE a.arrendador_id = ${dos.arrendador_id}::uuid
          AND c.inquilino_id = ${dos.inquilino_id}::uuid
        ORDER BY c.id
        FOR UPDATE OF c`;
      await tx.bloqueo.createMany({
        data: [{ ...dos, bloqueado_por }],
        skipDuplicates: true,
      });
    });
    return { bloqueado };
  }
}
