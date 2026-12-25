import { ConflictException } from '@nestjs/common';
import {
  MedioAceptacionPolitica,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import { VERSION_POLITICA } from './politica';

/** La persona dueña de la cuenta: sale siempre del token. */
export interface Titular {
  rol: RolSolicitante;
  id: string;
}

/** Para leer, junto con la cuenta, si ya aceptó la versión vigente. */
export const SELECT_ACEPTACION_VIGENTE = {
  where: { version: VERSION_POLITICA },
  select: { id: true },
  take: 1,
} as const;

/** El servidor avisa, no bloquea: la app publicada no conoce este campo. */
export function requiereAceptarPolitica(
  aceptacionesVigentes: ReadonlyArray<unknown>,
): boolean {
  return aceptacionesVigentes.length === 0;
}

/** La versión que vio la persona tiene que ser la vigente: no se acepta un texto que ya cambió. */
export function exigirVersionVigente(version: string): void {
  if (version !== VERSION_POLITICA) {
    throw new ConflictException({
      codigo: 'POLITICA_DESACTUALIZADA',
      mensaje: 'La política cambió. Léela otra vez antes de aceptarla.',
      detalles: { version: VERSION_POLITICA },
    });
  }
}

/** Solo se agrega: aceptar dos veces la misma versión conserva la primera. */
export async function registrarAceptacion(
  db: Pick<Prisma.TransactionClient, 'aceptacionPolitica'>,
  { rol, id }: Titular,
  medio: MedioAceptacionPolitica,
): Promise<void> {
  await db.aceptacionPolitica.createMany({
    data: [
      {
        ...(rol === RolSolicitante.ARRENDADOR
          ? { arrendador_id: id }
          : { inquilino_id: id }),
        version: VERSION_POLITICA,
        medio,
        aceptada_en: new Date(),
      },
    ],
    skipDuplicates: true,
  });
}
