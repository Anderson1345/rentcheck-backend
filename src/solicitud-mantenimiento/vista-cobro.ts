import {
  EstadoCobroArreglo,
  EstadoPago,
  Prisma,
  SentidoCobroArreglo,
} from '@prisma/client';
import {
  abonadoPorAcuerdos,
  SELECT_ACUERDOS_PARA_CUENTA,
} from '../common/acuerdo-cuenta.util';
import { sumar } from '../common/sumar';
import type { CobroArregloDto } from './dto/cobro-arreglo.dto';
import { repartoPosible } from './reparto-descuento';

/** Lo que alguna vez se le propuso pagar a quien vive ahí: con eso puede ver el costo y la factura. */
export const COBRO_QUE_MUESTRA_EL_COSTO = {
  sentido: SentidoCobroArreglo.LO_PAGA_EL_INQUILINO,
  estado: { not: EstadoCobroArreglo.RETIRADO },
} satisfies Prisma.CobroArregloWhereInput;

const SELECT_COBRO = {
  id: true,
  contrato_id: true,
  sentido: true,
  valor_centavos: true,
  motivo: true,
  estado: true,
  propuesto_por: true,
  creado_en: true,
  cerrado_en: true,
  quitar_pedido_por: true,
  perdonado_en: true,
  perdonado_centavos: true,
  contrato: { select: { acuerdos_pago: SELECT_ACUERDOS_PARA_CUENTA } },
  solicitud: { select: { costo_centavos: true } },
  pagos: {
    where: { estado: EstadoPago.APROBADO },
    select: { monto_centavos: true },
  },
  descuentos: {
    orderBy: { periodo: 'asc' },
    select: { periodo: true, valor_centavos: true, quitado_en: true },
  },
} satisfies Prisma.CobroArregloSelect;

type Cobro = Prisma.CobroArregloGetPayload<{ select: typeof SELECT_COBRO }>;

/** Los cobros de un arreglo, del más viejo al más nuevo. Los dos ven lo mismo. */
export async function cobrosDelArreglo(
  cliente: Pick<
    Prisma.TransactionClient,
    'cobroArreglo' | 'contrato' | 'descuentoCanon'
  >,
  solicitudId: string,
): Promise<CobroArregloDto[]> {
  const cobros = await cliente.cobroArreglo.findMany({
    where: { solicitud_id: solicitudId },
    orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
    select: SELECT_COBRO,
  });
  return Promise.all(
    cobros.map(async (cobro) => {
      const loPaga = cobro.sentido === SentidoCobroArreglo.LO_PAGA_EL_INQUILINO;
      const pagado =
        sumar(cobro.pagos.map((p) => p.monto_centavos)) +
        abonadoPorAcuerdos(cobro.contrato.acuerdos_pago, {
          concepto: 'ARREGLO',
          cobro_arreglo_id: cobro.id,
        });
      const perdonado = cobro.perdonado_centavos ?? 0;
      const aceptado = cobro.estado === EstadoCobroArreglo.ACEPTADO;
      return {
        id: cobro.id,
        sentido: cobro.sentido,
        valor_centavos: cobro.valor_centavos,
        motivo: cobro.motivo,
        estado: cobro.estado,
        propuesto_por: cobro.propuesto_por,
        creado_en: cobro.creado_en,
        cerrado_en: cobro.cerrado_en,
        costo_centavos:
          loPaga && cobro.estado !== EstadoCobroArreglo.RETIRADO
            ? cobro.solicitud.costo_centavos
            : null,
        pagado_centavos: pagado,
        perdonado_centavos: perdonado,
        perdonado_en: cobro.perdonado_en,
        pendiente_centavos:
          loPaga && aceptado
            ? Math.max(0, cobro.valor_centavos - pagado - perdonado)
            : 0,
        descuentos: await descuentosDe(cliente, cobro),
        quitar_pedido_por: cobro.quitar_pedido_por,
      };
    }),
  );
}

/** Sin responder, cómo quedaría si se acepta hoy; ya aceptado, lo que se guardó. */
async function descuentosDe(
  cliente: Parameters<typeof repartoPosible>[0],
  { sentido, estado, contrato_id, valor_centavos, descuentos }: Cobro,
): Promise<CobroArregloDto['descuentos']> {
  if (
    sentido === SentidoCobroArreglo.SE_LE_DESCUENTA &&
    estado === EstadoCobroArreglo.PROPUESTO
  ) {
    // Solo se propone lo que cabe; si después ya no cabe, se ve sin meses y al aceptar se dice por qué.
    const reparto = await repartoPosible(cliente, contrato_id, valor_centavos);
    return (reparto ?? []).map((d) => ({ ...d, quitado: false }));
  }
  return descuentos.map(({ quitado_en, ...d }) => ({
    ...d,
    quitado: quitado_en !== null,
  }));
}
