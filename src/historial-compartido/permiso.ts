import { EstadoConversacion, type Prisma, TipoAlerta } from '@prisma/client';
import { sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import type { PrismaService } from '../prisma/prisma.service';

/** El último instante del día de Bogotá que cae dentro de `dias`. */
export const finDelPermiso = (dias: number, ahora: Date): Date =>
  new Date(
    inicioDelDiaBogota(sumarDiasUTC(hoyEnBogota(ahora), dias + 1)).getTime() -
      1,
  );

/**
 * ÚNICA regla de si un permiso sirve: sin quitar, sin vencer, con la conversación abierta y la cuenta de quien lo dio también.
 * Se mira al leer: no depende de ninguna tarea ni de quién cerró la conversación. El bloqueo se mira aparte (`hayBloqueo`).
 */
export const permisoVivo = (ahora: Date) =>
  ({
    quitado_en: null,
    hasta: { gte: ahora },
    conversacion: { estado: EstadoConversacion.ABIERTA },
    inquilino: { baja_en: null },
  }) satisfies Prisma.HistorialCompartidoWhereInput;

/** El aviso tampoco queda contando que alguna vez se compartió. */
export async function olvidarAvisos(
  tx: Prisma.TransactionClient,
  conversacion: Prisma.ConversacionWhereInput,
): Promise<number> {
  const avisos = {
    tipo: TipoAlerta.HISTORIAL_COMPARTIDO,
    conversacion,
  } satisfies Prisma.AlertaWhereInput;
  await tx.envioPush.deleteMany({ where: { alerta: avisos } });
  return (await tx.alerta.deleteMany({ where: avisos })).count;
}

/** Tarea del día: los avisos de lo que se venció o se cerró. El permiso ya no servía desde antes. */
export async function olvidarPermisosCerrados(
  prisma: PrismaService,
  ahora: Date,
): Promise<{ avisos_borrados: number }> {
  return {
    avisos_borrados: await prisma.$transaction((tx) =>
      olvidarAvisos(tx, { historiales: { none: permisoVivo(ahora) } }),
    ),
  };
}
