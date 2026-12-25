import { Injectable } from '@nestjs/common';
import { Prisma, TipoHecho } from '@prisma/client';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import {
  type AnotarAvisoCobroDto,
  type AvisosCobroDto,
  MEDIOS_AVISO_COBRO,
  type MedioAvisoCobro,
} from './dto/expediente.dto';

/** Dos toques seguidos al mismo botón son uno solo. */
const REPETIDO_MS = 60_000;

/**
 * Cuándo quien arrienda abrió el mensaje o la llamada para cobrar (BK2 G6). RentCheck no sabe si lo envió ni si
 * contestaron, y no guarda el texto ni el teléfono.
 */
@Injectable()
export class AvisoCobroService {
  constructor(private readonly prisma: PrismaService) {}

  async ultimos(
    contratoId: string,
    arrendadorId: string,
  ): Promise<AvisosCobroDto> {
    await exigirContratoDelArrendador(this.prisma, arrendadorId, contratoId);
    return this.leer(this.prisma, contratoId);
  }

  async anotar(
    contratoId: string,
    arrendadorId: string,
    { medio, mes }: AnotarAvisoCobroDto,
  ): Promise<AvisosCobroDto> {
    return this.prisma.$transaction(
      async (tx) => {
        await exigirContratoDelArrendador(tx, arrendadorId, contratoId);
        await bloquearContrato(tx, contratoId);
        const ultimo = await this.ultimo(tx, contratoId, medio);
        if (!ultimo || Date.now() - ultimo.getTime() > REPETIDO_MS) {
          await registrarHecho(tx, {
            tipo: 'AVISO_COBRO_ABIERTO',
            contrato_id: contratoId,
            quien: elArrendador(arrendadorId),
            antes: null,
            despues: { medio, mes: mes ?? null },
          });
        }
        return this.leer(tx, contratoId);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async leer(
    db: Prisma.TransactionClient,
    contratoId: string,
  ): Promise<AvisosCobroDto> {
    const hoy = hoyEnBogota().getTime();
    const ultimos: AvisosCobroDto['ultimos'] = [];
    for (const medio of MEDIOS_AVISO_COBRO) {
      const ultimo_en = await this.ultimo(db, contratoId, medio);
      ultimos.push({
        medio,
        ultimo_en,
        hoy: ultimo_en !== null && hoyEnBogota(ultimo_en).getTime() === hoy,
      });
    }
    return { ultimos };
  }

  private async ultimo(
    db: Prisma.TransactionClient,
    contratoId: string,
    medio: MedioAvisoCobro,
  ): Promise<Date | null> {
    const hecho = await db.hecho.findFirst({
      where: {
        contrato_id: contratoId,
        tipo: TipoHecho.AVISO_COBRO_ABIERTO,
        despues: { path: ['medio'], equals: medio },
      },
      orderBy: { secuencia: 'desc' },
      select: { ocurrido_en: true },
    });
    return hecho?.ocurrido_en ?? null;
  }
}
