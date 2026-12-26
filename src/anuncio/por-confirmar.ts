import { EstadoAnuncio, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import { fechaDeAlerta } from '../alerta/textos-alerta';
import { sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import type { PrismaService } from '../prisma/prisma.service';
import { DIAS_VISIBLE_SIN_CONFIRMAR } from './tipos';
import { CONTRATOS_DEL_LUGAR, libreDesde, venceEn } from './visibilidad';

const DIAS_DE_AVISO = 2;

/**
 * Para las tareas diarias: avisa, dos días antes, que un anuncio va a dejar de verse si nadie confirma. Una sola vez por
 * confirmación (`recordado_en`), aunque se corra varias veces o a la vez. Un día sin tareas no lo pierde: sale al siguiente.
 * Devuelve cuántos avisó.
 */
export async function avisarAnunciosPorConfirmar(
  prisma: PrismaService,
  ahora: Date = new Date(),
): Promise<number> {
  const hoy = hoyEnBogota(ahora);
  // Los confirmados hasta el final del día que cumple 13 días hoy.
  const antesDe = inicioDelDiaBogota(
    sumarDiasUTC(hoy, DIAS_DE_AVISO - DIAS_VISIBLE_SIN_CONFIRMAR + 1),
  );
  const pendientes = await prisma.anuncio.findMany({
    where: {
      estado: EstadoAnuncio.PUBLICADO,
      recordado_en: null,
      confirmado_en: { lt: antesDe },
      arrendador: { baja_en: null },
    },
    orderBy: { confirmado_en: 'asc' },
    select: {
      id: true,
      arrendador_id: true,
      confirmado_en: true,
      unidad: {
        select: {
          nombre: true,
          disponible_desde: true,
          contratos: CONTRATOS_DEL_LUGAR,
        },
      },
    },
  });
  let avisados = 0;
  for (const { id, arrendador_id, confirmado_en, unidad } of pendientes) {
    // Alguien ya vive ahí: preguntar si sigue libre no tiene sentido.
    if (libreDesde(unidad, hoy).ocupada) continue;
    const vence = venceEn(confirmado_en);
    const mensaje =
      vence.getTime() > ahora.getTime()
        ? `¿«${unidad.nombre}» sigue libre? Confírmalo antes del ${fechaDeAlerta(hoyEnBogota(vence))} para que tu anuncio se siga viendo.`
        : `¿«${unidad.nombre}» sigue libre? Tu anuncio ya no se ve. Confírmalo para que vuelva a salir.`;
    const avisado = await prisma.$transaction(async (tx) => {
      const { count } = await tx.anuncio.updateMany({
        where: {
          id,
          estado: EstadoAnuncio.PUBLICADO,
          recordado_en: null,
          confirmado_en,
        },
        data: { recordado_en: ahora },
      });
      if (count === 0) return false;
      await crearAlerta(tx, {
        arrendador_id,
        anuncio_id: id,
        tipo: TipoAlerta.ANUNCIO_POR_CONFIRMAR,
        mensaje,
        creado_en: ahora,
      });
      return true;
    });
    if (avisado) avisados += 1;
  }
  return avisados;
}
