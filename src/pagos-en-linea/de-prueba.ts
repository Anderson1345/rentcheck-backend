import type { Prisma } from '@prisma/client';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';

/*
 * Dónde hay un pago de prueba (BK4 J6): lo que necesitan los documentos, la puntualidad y las páginas públicas para no
 * presentarlo nunca como plata de verdad. Quien no tiene ninguno ve todo igual que siempre.
 */

/** Los de un contrato, también los que después se anularon: un documento de antes los contaba. */
export const SELECT_PAGOS_DE_PRUEBA = {
  where: { es_de_prueba: true },
  select: {
    monto_centavos: true,
    concepto: true,
    periodo: true,
    cobro_arreglo_id: true,
    cuota_id: true,
    resuelto_en: true,
    anulado_en: true,
    cuota: {
      select: {
        acuerdo: {
          select: { cubiertos: { select: { concepto: true, periodo: true } } },
        },
      },
    },
  },
} as const satisfies Prisma.Contrato$pagosArgs;
export type PagoDePrueba = Prisma.PagoGetPayload<
  Pick<typeof SELECT_PAGOS_DE_PRUEBA, 'select'>
>;

/** Los que contaban en la cuenta en ese instante. */
export const contabanEn = <
  P extends Pick<PagoDePrueba, 'resuelto_en' | 'anulado_en'>,
>(
  pagos: P[],
  instante: Date,
): P[] =>
  pagos.filter(
    ({ resuelto_en, anulado_en }) =>
      (!resuelto_en || resuelto_en <= instante) &&
      (!anulado_en || anulado_en > instante),
  );

/**
 * Los meses (`AAAA-MM`) que se pagaron, del todo o en parte, con plata de prueba. Con una cuota de prueba entran todos los
 * meses de su acuerdo: la plata de las cuotas no dice de cuál es.
 */
export const mesesDePrueba = (pagos: PagoDePrueba[]): Set<string> =>
  new Set(
    pagos
      .flatMap((p) => [p, ...(p.cuota?.acuerdo.cubiertos ?? [])])
      .filter((p) => p.concepto === 'CANON' && p.periodo !== null)
      .map((p) => p.periodo!.toISOString().slice(0, 7)),
  );

/** Para `select` de un contrato que además dice cómo se ha pagado: lo de siempre y lo que hace falta para apartar lo de prueba. */
export const MARCA_DE_PRUEBA = {
  ...SELECT_PAGOS_DE_PRUEBA.select,
  es_de_prueba: true,
} as const satisfies Prisma.PagoSelect;

/** Si un mes de la cuenta se pagó, del todo o en parte, con pagos de prueba que hoy cuentan. */
export function seHizoConPrueba(
  pagos: (PagoDePrueba & { es_de_prueba: boolean })[],
): (periodo: PeriodoEstadoCuenta) => boolean {
  const meses = mesesDePrueba(
    contabanEn(
      pagos.filter((p) => p.es_de_prueba),
      new Date(),
    ),
  );
  return ({ estado, periodo }) =>
    estado === 'PAGADO' && meses.has(periodo.toISOString().slice(0, 7));
}

/** Los de un contrato que contaban en ese instante. */
export async function pagosDePruebaDe(
  db: Pick<Prisma.TransactionClient, 'pago'>,
  contratoId: string,
  instante: Date,
): Promise<PagoDePrueba[]> {
  return contabanEn(
    await db.pago.findMany({
      where: { contrato_id: contratoId, es_de_prueba: true },
      select: SELECT_PAGOS_DE_PRUEBA.select,
    }),
    instante,
  );
}
