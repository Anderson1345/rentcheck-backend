import { Prisma } from '@prisma/client';
import type { FiltrosPortal } from '../anuncio/tipos';
import {
  condicionesDeFiltros,
  seVeSql,
  TABLAS_DEL_ANUNCIO,
} from './busqueda-sql';
import {
  codificarCursor,
  decodificarCursor,
  type OrdenBusqueda,
  ORDENES,
} from './orden';

export interface Pedido {
  filtros: FiltrosPortal;
  orden: OrdenBusqueda;
  limite: number;
  cursor?: string;
}

export interface Pagina {
  ids: string[];
  /** Cuántos hay en total, no solo en esta página. */
  cantidad: number;
  siguiente_cursor: string | null;
}

type Llave = bigint | Date | Prisma.Decimal;
interface Fila {
  cantidad: number;
  id: string | null;
  llave: Llave | null;
}

const comoTexto = (llave: Llave): string =>
  llave instanceof Date
    ? llave.toISOString()
    : typeof llave === 'bigint'
      ? String(llave)
      : llave.toFixed();

/**
 * Los ids de una página, en orden. Una sola consulta. Se sigue desde el último que se vio y no desde un número de fila:
 * si alguien publica en medio, nada se corre.
 */
export async function buscarIds(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  { filtros, orden, limite, cursor }: Pedido,
  ahora: Date,
): Promise<Pagina> {
  const { llave, direccion, tipo } = ORDENES[orden];
  const sentido = direccion === 'ASC' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  let despues = Prisma.sql`true`;
  if (cursor !== undefined) {
    const ultimo = decodificarCursor(orden, cursor);
    const valor = Prisma.sql`${ultimo.llave}::text::${tipo}`;
    const signo = direccion === 'ASC' ? Prisma.sql`>` : Prisma.sql`<`;
    despues = Prisma.sql`(llave ${signo} ${valor} OR (llave = ${valor} AND id > ${ultimo.id}::uuid))`;
  }
  const filas = await db.$queryRaw<Fila[]>`
    WITH encontrados AS (
      SELECT a.id, ${llave} AS llave
      FROM ${TABLAS_DEL_ANUNCIO}
      WHERE ${seVeSql(ahora)} AND ${condicionesDeFiltros(filtros)}
    )
    SELECT todos.cantidad, pagina.id, pagina.llave
    FROM (SELECT count(*)::int AS cantidad FROM encontrados) todos
    LEFT JOIN (
      SELECT id, llave FROM encontrados
      WHERE ${despues}
      ORDER BY llave ${sentido}, id
      LIMIT ${limite + 1}
    ) pagina ON true
    ORDER BY pagina.llave ${sentido}, pagina.id`;
  const pagina = filas.flatMap(({ id, llave: valor }) =>
    id !== null && valor !== null ? [{ id, llave: comoTexto(valor) }] : [],
  );
  const esta = pagina.slice(0, limite);
  const ultimo = esta.at(-1);
  return {
    ids: esta.map(({ id }) => id),
    cantidad: filas[0].cantidad,
    siguiente_cursor:
      pagina.length > limite && ultimo ? codificarCursor(orden, ultimo) : null,
  };
}
