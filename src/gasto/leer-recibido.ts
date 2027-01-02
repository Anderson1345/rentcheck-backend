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
 * BK4 J6: cuánto de esto es de prueba (`Pago.es_de_prueba`) se agrega aquí, leyéndolo junto con los demás datos del pago,
 * como una segunda suma. Lo recibido no cambia: sigue siendo el de Ingresos.
 */
export async function leerRecibido(
  prisma: PrismaService,
  arrendadorId: string,
  { desde, hasta }: RangoDelAnio,
): Promise<RecibidoPorInmueble> {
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
        select: { estado: true, monto_centavos: true, fecha_reportada: true },
      },
    },
  });
  const recibido: RecibidoPorInmueble = new Map();
  for (const { unidad, pagos } of contratos) {
    const meses = recibido.get(unidad.inmueble_id) ?? Array<number>(12).fill(0);
    sumarIngresosDelAnio(meses, { pagos }, hasta);
    recibido.set(unidad.inmueble_id, meses);
  }
  return recibido;
}
