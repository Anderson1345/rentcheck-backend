import {
  EstadoPago,
  EstadoSolicitudMantenimiento,
  Prisma,
} from '@prisma/client';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import { type CuentaDelArreglo, cuentaDelArreglo } from './lo-que-aporta';

export interface ArregloResuelto extends CuentaDelArreglo {
  id: string;
  titulo: string | null;
  inmueble_id: string;
  unidad: string;
  /** El día de Bogotá en que quedó resuelto. */
  dia: Date;
  /** null: sin costo anotado. */
  costo_centavos: number | null;
}

/** Los instantes de unos días de Bogotá: `desde` incluido y `antesDe` no. */
export const resueltosEntre = (desde: Date, antesDe: Date) =>
  ({
    resuelta_en: {
      gte: inicioDelDiaBogota(desde),
      lt: inicioDelDiaBogota(antesDe),
    },
  }) satisfies Prisma.SolicitudMantenimientoWhereInput;

/** Los arreglos resueltos de quien arrienda, con lo que suma cada uno. Dos lecturas, sin importar cuántos haya. */
export async function leerArreglos(
  db: Pick<Prisma.TransactionClient, 'solicitudMantenimiento' | 'contrato'>,
  arrendadorId: string,
  cuales: Prisma.SolicitudMantenimientoWhereInput,
): Promise<ArregloResuelto[]> {
  const arreglos = await db.solicitudMantenimiento.findMany({
    where: {
      ...cuales,
      arrendador_id: arrendadorId,
      estado: EstadoSolicitudMantenimiento.RESUELTO,
      resuelta_en: cuales.resuelta_en ?? { not: null },
    },
    orderBy: [{ resuelta_en: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      titulo: true,
      resuelta_en: true,
      costo_centavos: true,
      unidad: { select: { nombre: true, inmueble_id: true } },
      cobros: {
        // Los demás no tienen pagos ni descuentos vigentes.
        where: { estado: { in: ['ACEPTADO', 'PERDONADO'] } },
        select: {
          id: true,
          contrato_id: true,
          pagos: {
            where: { estado: EstadoPago.APROBADO },
            select: { monto_centavos: true },
          },
          descuentos: {
            select: { periodo: true, valor_centavos: true, quitado_en: true },
          },
        },
      },
    },
  });
  const contratoIds = new Set(
    arreglos.flatMap((a) => a.cobros.map((c) => c.contrato_id)),
  );
  const contratos = new Map(
    contratoIds.size === 0
      ? []
      : (
          await db.contrato.findMany({
            where: { id: { in: [...contratoIds] } },
            select: { id: true, ...SELECT_PARA_ESTADO_CUENTA },
          })
        ).map((c) => [
          c.id,
          {
            estado: c.estado,
            acuerdos_pago: c.acuerdos_pago,
            periodos: periodosDelContrato(c),
          },
        ]),
  );
  return arreglos.map(({ unidad, resuelta_en, cobros, ...a }) => ({
    ...a,
    inmueble_id: unidad.inmueble_id,
    unidad: unidad.nombre,
    dia: hoyEnBogota(resuelta_en!),
    ...cuentaDelArreglo(
      a.costo_centavos,
      cobros.map((c) => ({ ...c, contrato: contratos.get(c.contrato_id)! })),
    ),
  }));
}
