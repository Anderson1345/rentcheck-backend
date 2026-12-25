import { ConflictException } from '@nestjs/common';
import { EstadoPago, type Prisma } from '@prisma/client';
import { repartirDescuento } from '../common/descuento-canon.util';
import type { DescuentoParaCuenta } from '../common/estado-cuenta.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';

type Cliente = Pick<Prisma.TransactionClient, 'contrato' | 'descuentoCanon'>;

async function leerCuenta(cliente: Cliente, contratoId: string) {
  const contrato = await cliente.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: SELECT_PARA_ESTADO_CUENTA,
  });
  return {
    contrato,
    periodos: periodosDelContrato(contrato),
    // También un efectivo por confirmar, que no pone el mes EN_REVISION.
    por_revisar: contrato.pagos
      .filter(
        (p) => p.estado === EstadoPago.PENDIENTE && p.concepto === 'CANON',
      )
      .map((p) => p.periodo),
  };
}

/** Cómo quedaría hoy el descuento, mes por mes; null si no cabe. La misma cuenta para verlo y para guardarlo. */
export async function repartoPosible(
  cliente: Cliente,
  contratoId: string,
  valor_centavos: number,
): Promise<DescuentoParaCuenta[] | null> {
  const { contrato, periodos, por_revisar } = await leerCuenta(
    cliente,
    contratoId,
  );
  return repartirDescuento({
    valor_centavos,
    periodos,
    por_revisar,
    canon_centavos: contrato.canon_centavos,
    desde: contrato.cuentas_desde ?? contrato.fecha_inicio,
    descuentos: contrato.descuentos_canon,
  });
}

export async function repartoDeHoy(
  ...datos: Parameters<typeof repartoPosible>
): Promise<DescuentoParaCuenta[]> {
  const reparto = await repartoPosible(...datos);
  if (!reparto) {
    throw new ConflictException({
      codigo: 'DESCUENTO_MUY_LARGO',
      mensaje:
        'Ese valor tardaría más de diez años en descontarse. Revisa que esté bien escrito.',
    });
  }
  return reparto;
}

/**
 * Los descuentos de un cobro que todavía se pueden quitar: de meses que no han llegado o que no se han vencido, y sin
 * ningún pago aprobado ni por revisar. Lo de un mes pagado o vencido ya contó y se queda.
 */
export async function descuentosQueSePuedenQuitar(
  cliente: Cliente,
  contratoId: string,
  cobroId: string,
) {
  const { periodos, por_revisar } = await leerCuenta(cliente, contratoId);
  const conPago = new Set(por_revisar.map((f) => f.getTime()));
  const hoy = hoyEnBogota();
  const yaContaron = new Set(
    periodos
      .filter(
        (p) =>
          p.estado !== 'PENDIENTE' ||
          p.fecha_limite < hoy ||
          p.monto_aprobado_centavos > 0 ||
          conPago.has(p.periodo.getTime()),
      )
      .map((p) => p.periodo.getTime()),
  );
  const vigentes = await cliente.descuentoCanon.findMany({
    where: { cobro_id: cobroId, quitado_en: null },
    orderBy: { periodo: 'asc' },
    select: { id: true, periodo: true, valor_centavos: true },
  });
  const quitables = vigentes.filter(
    (d) => !yaContaron.has(d.periodo.getTime()),
  );
  return { quitables, quedan: vigentes.length - quitables.length };
}
