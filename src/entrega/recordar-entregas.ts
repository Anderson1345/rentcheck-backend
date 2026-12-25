import { EstadoActaEntrega, EstadoContrato, TipoAlerta } from '@prisma/client';
import { alertarAlInquilinoDelContrato } from '../alerta/crear-alerta';
import { sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import type { PrismaService } from '../prisma/prisma.service';
import { NOMBRE_DEL_MOMENTO } from './entrega.service';

export const DIAS_PARA_RECORDAR = 3;

/**
 * Un solo recordatorio, a los 3 días de poder verla (desde que se envió o desde que tuvo su cuenta). Una versión
 * reemplazada por otra no se recuerda: ya no se puede responder.
 */
export async function recordarEntregas(
  prisma: PrismaService,
  ahora: Date,
): Promise<{ creadas: number }> {
  const limite = inicioDelDiaBogota(
    sumarDiasUTC(hoyEnBogota(ahora), 1 - DIAS_PARA_RECORDAR),
  );
  const enviadas = await prisma.actaEntrega.findMany({
    where: {
      estado: EstadoActaEntrega.ENVIADA,
      recordada_en: null,
      enviada_en: { lt: limite },
      contrato: {
        vinculado_en: { lt: limite },
        estado: { not: EstadoContrato.CANCELADO },
        inquilino: { baja_en: null },
      },
    },
    select: { id: true, contrato_id: true, momento: true, version: true },
  });
  let creadas = 0;
  for (const { id, contrato_id, momento, version } of enviadas) {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.actaEntrega.updateMany({
        where: { id, estado: EstadoActaEntrega.ENVIADA, recordada_en: null },
        data: { recordada_en: ahora },
      });
      const reemplazada = await tx.actaEntrega.count({
        where: {
          contrato_id,
          momento,
          version: { gt: version },
          estado: { not: EstadoActaEntrega.EN_ARMADO },
        },
      });
      if (count === 0 || reemplazada > 0) return;
      await alertarAlInquilinoDelContrato(tx, contrato_id, {
        tipo: TipoAlerta.ENTREGA_SIN_RESPONDER,
        mensaje: `Todavía puedes responder la ${NOMBRE_DEL_MOMENTO[momento]} de {unidad} y dejar tus notas.`,
      });
      creadas += 1;
    });
  }
  return { creadas };
}
