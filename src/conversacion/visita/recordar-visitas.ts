import { Logger } from '@nestjs/common';
import { EstadoVisita, RolSolicitante, TipoAlerta } from '@prisma/client';
import { sumarDiasUTC } from '../../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../../common/hoy-bogota.util';
import { deArrendador } from '../../common/quien-mira';
import type { PrismaService } from '../../prisma/prisma.service';
import { avisarSiempre } from '../avisar';
import { tomarConversacion } from '../conversacion-propia';
import { horaDeVisita } from './hora-de-visita';

const logger = new Logger('RecordarVisitas');

/**
 * Para las tareas diarias: recuerda a los dos las visitas confirmadas que quedan por hacer hoy. Una sola vez por visita
 * (`recordada_en`), aunque se corra varias veces o a la vez; si una falla, siguen las demás. Devuelve cuántas recordó.
 */
export async function recordarVisitasDeHoy(
  prisma: PrismaService,
  ahora: Date = new Date(),
): Promise<number> {
  const manana = inicioDelDiaBogota(sumarDiasUTC(hoyEnBogota(ahora), 1));
  const deHoy = {
    estado: EstadoVisita.CONFIRMADA,
    recordada_en: null,
    escogido: { gt: ahora, lt: manana },
  } as const;
  const pendientes = await prisma.visita.findMany({
    where: {
      ...deHoy,
      conversacion: { anuncio: { arrendador: { baja_en: null } } },
    },
    orderBy: { escogido: 'asc' },
    select: {
      id: true,
      conversacion: {
        select: { id: true, anuncio: { select: { arrendador_id: true } } },
      },
    },
  });
  let recordadas = 0;
  for (const { id, conversacion: donde } of pendientes) {
    try {
      const recordada = await prisma.$transaction(async (tx) => {
        const conversacion = await tomarConversacion(
          tx,
          donde.id,
          deArrendador(donde.anuncio.arrendador_id),
        );
        const [visita] = await tx.visita.updateManyAndReturn({
          where: { id, ...deHoy },
          data: { recordada_en: ahora },
          select: { escogido: true },
        });
        if (!visita?.escogido) return false;
        const hora = horaDeVisita(visita.escogido);
        const tipo = TipoAlerta.VISITA_HOY;
        await avisarSiempre(tx, RolSolicitante.ARRENDADOR, conversacion, {
          tipo,
          mensaje: `Hoy a las ${hora} tienes una visita a «${conversacion.unidad_nombre}».`,
          creado_en: ahora,
        });
        await avisarSiempre(tx, RolSolicitante.INQUILINO, conversacion, {
          tipo,
          mensaje: `Hoy a las ${hora} tienes una visita. Abre la conversación para ver la dirección y quién te recibe.`,
          creado_en: ahora,
        });
        return true;
      });
      if (recordada) recordadas += 1;
    } catch (error) {
      logger.error(
        `No se pudo recordar la visita ${id}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
  return recordadas;
}
