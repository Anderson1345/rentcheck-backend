import { Injectable, NotFoundException } from '@nestjs/common';
import { RolSolicitante } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { BloqueoDto } from './dto/bloqueo.dto';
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
      // Espera a la pregunta que esa persona esté haciendo: todavía no hay conversación que bloquear.
      await tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${dos.inquilino_id}::uuid FOR NO KEY UPDATE`;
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
