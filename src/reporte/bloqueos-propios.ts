import { type Prisma, RolSolicitante } from '@prisma/client';
import { datosEnTexto } from '../anuncio/texto-con-datos';
import type { QuienMira } from '../common/quien-mira';
import { primerNombre } from '../enlace/enlace-html';

/** Los que puso esta persona. Es el único filtro: el que puso la otra nunca se lee aquí. */
export const losQuePuso = ({ rol, id }: QuienMira) =>
  rol === RolSolicitante.ARRENDADOR
    ? { arrendador_id: id, bloqueado_por: rol }
    : { inquilino_id: id, bloqueado_por: rol };

/** Solo el primer nombre, y solo si lo que escribió es un nombre (R16). */
function nombreVisible(
  { nombre, baja_en }: { nombre: string; baja_en: Date | null },
  sinNombre: string,
): string {
  if (baja_en !== null) return 'Cuenta cerrada';
  const primero = primerNombre(nombre);
  return primero && datosEnTexto(primero).length === 0 ? primero : sinNombre;
}

const SELECT_NOMBRE = { select: { nombre: true, baja_en: true } } as const;

/** A quién bloqueó, el último primero. */
export async function bloqueosDe(
  db: Pick<Prisma.TransactionClient, 'bloqueo'>,
  quien: QuienMira,
): Promise<
  {
    id: string;
    nombre: string;
    desde: Date;
    arrendador_id: string;
    inquilino_id: string;
  }[]
> {
  const filas = await db.bloqueo.findMany({
    where: losQuePuso(quien),
    orderBy: [{ creado_en: 'desc' }, { id: 'asc' }],
    select: {
      id: true,
      creado_en: true,
      arrendador_id: true,
      inquilino_id: true,
      arrendador: SELECT_NOMBRE,
      inquilino: SELECT_NOMBRE,
    },
  });
  return filas.map(({ creado_en, arrendador, inquilino, ...fila }) => ({
    ...fila,
    desde: creado_en,
    nombre:
      quien.rol === RolSolicitante.ARRENDADOR
        ? nombreVisible(inquilino, 'Quien busca')
        : nombreVisible(arrendador, 'Quien arrienda'),
  }));
}
