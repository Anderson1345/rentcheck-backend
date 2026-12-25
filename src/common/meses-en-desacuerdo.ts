import type { Prisma } from '@prisma/client';

/**
 * Los meses (primer día, `AAAA-MM-DD`) con un pago del canon en desacuerdo. Solo se dice: el mes suma lo mismo, porque
 * un desacuerdo no cambia la cuenta.
 */
export async function mesesEnDesacuerdo(
  cliente: Pick<Prisma.TransactionClient, 'pago'>,
  contratoId: string,
): Promise<ReadonlySet<string>> {
  const pagos = await cliente.pago.findMany({
    where: {
      contrato_id: contratoId,
      concepto: 'CANON',
      desacuerdos: { some: { resuelto_en: null } },
    },
    select: { periodo: true },
  });
  return new Set(pagos.map((p) => claveDeMes(p.periodo)));
}

export const claveDeMes = (periodo: Date): string =>
  periodo.toISOString().slice(0, 10);

/** Le agrega a cada mes de un estado de cuenta si tiene un desacuerdo abierto. */
export function conDesacuerdos<
  P extends { periodo: Date },
  E extends { periodos: P[] },
>(estado: E, enDesacuerdo: ReadonlySet<string>) {
  return {
    ...estado,
    periodos: estado.periodos.map((p) => ({
      ...p,
      desacuerdo_abierto: enDesacuerdo.has(claveDeMes(p.periodo)),
    })),
  };
}
