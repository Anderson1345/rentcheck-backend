import { type Prisma, RolSolicitante } from '@prisma/client';
import { exigirContratoDelArrendador } from './contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from './contrato-vinculado-inquilino';

/** Una de las dos partes, siempre desde su token. */
export interface QuienMira {
  rol: RolSolicitante;
  id: string;
}

export const deArrendador = (id: string): QuienMira => ({
  rol: RolSolicitante.ARRENDADOR,
  id,
});
export const deInquilino = (id: string): QuienMira => ({
  rol: RolSolicitante.INQUILINO,
  id,
});

/** 404 si el contrato no es de quien pregunta, con las reglas de cada rol. */
export async function exigirContratoDe(
  db: Pick<Prisma.TransactionClient, 'contrato'>,
  contratoId: string,
  { rol, id }: QuienMira,
): Promise<void> {
  if (rol === RolSolicitante.ARRENDADOR) {
    await exigirContratoDelArrendador(db, id, contratoId);
  } else {
    await contratoVinculadoDelInquilino(db, id, contratoId, { id: true });
  }
}
