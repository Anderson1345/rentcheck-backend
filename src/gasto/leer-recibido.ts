import { EstadoPago } from '@prisma/client';
import { sumarIngresosDelAnio } from '../common/panel-arrendador.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RangoDelAnio } from './rango-del-anio';

/** Por inmueble, lo recibido de enero a diciembre. */
export type RecibidoPorInmueble = Map<string, number[]>;

/**
 * Lo recibido en un año, con la misma función de Ingresos: todo pago APROBADO, por el día en que se pagó y en el inmueble de
 * su contrato.
 *
 * `de_prueba` es cuánto de eso se pagó en línea de prueba (BK4 J6), con la misma función. Ya está dentro de `recibido`, que no
 * cambia: sigue siendo el de Ingresos.
 */
export async function leerRecibido(
  prisma: PrismaService,
  arrendadorId: string,
  { desde, hasta }: RangoDelAnio,
): Promise<{ recibido: RecibidoPorInmueble; de_prueba: RecibidoPorInmueble }> {
  const pagosDelAnio = {
    estado: EstadoPago.APROBADO,
    fecha_reportada: { gte: desde, lte: hasta },
  };
  const contratos = await prisma.contrato.findMany({
    where: { arrendador_id: arrendadorId, pagos: { some: pagosDelAnio } },
    select: {
      unidad: { select: { inmueble_id: true } },
      pagos: {
        where: pagosDelAnio,
        select: {
          estado: true,
          monto_centavos: true,
          fecha_reportada: true,
          es_de_prueba: true,
        },
      },
    },
  });
  const recibido: RecibidoPorInmueble = new Map();
  const de_prueba: RecibidoPorInmueble = new Map();
  for (const { unidad, pagos } of contratos) {
    for (const [suma, cuales] of [
      [recibido, pagos],
      [de_prueba, pagos.filter((p) => p.es_de_prueba)],
    ] as const) {
      const meses = suma.get(unidad.inmueble_id) ?? Array<number>(12).fill(0);
      sumarIngresosDelAnio(meses, { pagos: cuales }, hasta);
      suma.set(unidad.inmueble_id, meses);
    }
  }
  return { recibido, de_prueba };
}
