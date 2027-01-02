import { type Prisma, RolSolicitante } from '@prisma/client';

// Nada de esto pregunta si no hay a quién nombrar: a quien no tiene ayuda no le cuesta ni una consulta (BK4 J3).

type Ids = readonly (string | null)[];

const unicos = (ids: Ids) => [...new Set(ids.filter((id) => id !== null))];

/** Cómo le dice el dueño a quien entró por cada acceso. Sin nombre si alguna de las dos cuentas se cerró. */
export async function nombresDeQuienAyuda(
  db: Pick<Prisma.TransactionClient, 'accesoAyudante'>,
  accesos: Ids,
): Promise<Map<string, string>> {
  const id = { in: unicos(accesos) };
  if (id.in.length === 0) return new Map();
  const filas = await db.accesoAyudante.findMany({
    where: { id },
    select: { id: true, nombre: true },
  });
  return new Map(
    filas.map((a) => [
      a.id,
      a.nombre ?? 'alguien que le ayudaba a quien arrienda',
    ]),
  );
}

/** De quién son los arriendos de cada acceso. */
export async function duenosDeAccesos(
  db: Pick<Prisma.TransactionClient, 'accesoAyudante'>,
  accesos: Ids,
): Promise<Map<string, string>> {
  const id = { in: unicos(accesos) };
  if (id.in.length === 0) return new Map();
  const filas = await db.accesoAyudante.findMany({
    where: { id },
    select: { id: true, arrendador: { select: { nombre: true } } },
  });
  return new Map(filas.map((a) => [a.id, a.arrendador.nombre]));
}

/** «Lo anotó Paola», para cada pago que anotó alguien que ayuda. */
export async function quienAnotoPagos(
  db: Pick<Prisma.TransactionClient, 'hecho' | 'accesoAyudante'>,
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
    select: { pago_id: true, ayudante_id: true },
  });
  const nombres = await nombresDeQuienAyuda(
    db,
    hechos.map((h) => h.ayudante_id),
  );
  return new Map(
    hechos.map((h) => [h.pago_id!, `Lo anotó ${nombres.get(h.ayudante_id!)}`]),
  );
}
