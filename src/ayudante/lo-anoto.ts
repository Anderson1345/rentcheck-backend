import { type Prisma, RolSolicitante } from '@prisma/client';

/** Cómo le dice el dueño; sin nombre si alguna de las dos cuentas se cerró. */
export const nombreDeQuienAyuda = (acceso: { nombre: string | null }) =>
  acceso.nombre ?? 'alguien que le ayudaba a quien arrienda';

/** «Lo anotó Paola», para cada pago que anotó alguien que ayuda. Solo pregunta si hay alguno que anotó quien arrienda. */
export async function quienAnotoPagos(
  db: Pick<Prisma.TransactionClient, 'hecho'>,
  pagos: readonly { id: string; registrado_por: RolSolicitante }[],
): Promise<Map<string, string>> {
  const anotados = pagos.filter(
    (p) => p.registrado_por === RolSolicitante.ARRENDADOR,
  );
  if (anotados.length === 0) return new Map();
  const hechos = await db.hecho.findMany({
    where: {
      pago_id: { in: anotados.map((p) => p.id) },
      tipo: 'PAGO_ANOTADO',
      ayudante_id: { not: null },
    },
    select: { pago_id: true, ayudante: { select: { nombre: true } } },
  });
  return new Map(
    hechos.map((h) => [
      h.pago_id!,
      `Lo anotó ${nombreDeQuienAyuda(h.ayudante!)}`,
    ]),
  );
}
