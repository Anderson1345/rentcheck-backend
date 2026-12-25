import { EstadoAcuerdoPago, Prisma, TipoAlerta } from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../alerta/crear-alerta';
import { sumar } from '../common/sumar';
import {
  type QuienHizo,
  registrarHecho,
  SISTEMA,
} from '../hecho/registrar-hecho';

/** Un acuerdo no guarda su total: es la suma de sus cuotas. */
const totalDe = (cuotas: { valor_centavos: number }[]) =>
  sumar(cuotas.map((c) => c.valor_centavos));

export const SELECT_PARA_CAMBIAR = {
  id: true,
  contrato_id: true,
  estado: true,
  propuesto_por: true,
  cuotas: { select: { valor_centavos: true } },
} satisfies Prisma.AcuerdoPagoSelect;

/**
 * Todo cambio de estado de un acuerdo, condicionado al anterior y con su hecho. Devuelve si aplicó. Quien llama ya
 * bloqueó el contrato y recalcula su estado de pago después.
 */
export async function pasarAcuerdoA(
  tx: Prisma.TransactionClient,
  acuerdo: {
    id: string;
    contrato_id: string;
    estado: EstadoAcuerdoPago;
    cuotas: { valor_centavos: number }[];
  },
  estado: EstadoAcuerdoPago,
  quien: QuienHizo,
  datos: Prisma.AcuerdoPagoUncheckedUpdateManyInput = {
    cerrado_en: new Date(),
  },
): Promise<boolean> {
  const { count } = await tx.acuerdoPago.updateMany({
    where: { id: acuerdo.id, estado: acuerdo.estado },
    data: {
      terminar_pedido_por: null,
      terminar_pedido_en: null,
      ...datos,
      estado,
    },
  });
  if (count === 0) return false;
  await registrarHecho(tx, {
    tipo: 'ACUERDO_CAMBIO_ESTADO',
    contrato_id: acuerdo.contrato_id,
    quien,
    antes: { estado: acuerdo.estado },
    despues: { estado, total_centavos: totalDe(acuerdo.cuotas) },
  });
  return true;
}

export async function avisarALosDos(
  tx: Prisma.TransactionClient,
  contratoId: string,
  tipo: TipoAlerta,
  mensaje: string,
): Promise<void> {
  await alertarAlArrendadorDelContrato(tx, contratoId, tipo, mensaje);
  await alertarAlInquilinoDelContrato(tx, contratoId, { tipo, mensaje });
}

/**
 * Después de aprobar, anotar o anular el pago de una cuota y ANTES de recalcular la cuenta: con todo pagado queda
 * CUMPLIDO, y si se anula uno vuelve a estar VIGENTE. Si entretanto se aceptó otro, queda TERMINADO y lo que falte
 * vuelve a sus meses: nunca hay dos vigentes.
 */
export async function revisarAcuerdoDeCuota(
  tx: Prisma.TransactionClient,
  cuotaId: string | null,
): Promise<void> {
  if (!cuotaId) return;
  const acuerdo = await tx.acuerdoPago.findFirstOrThrow({
    where: { cuotas: { some: { id: cuotaId } } },
    select: {
      ...SELECT_PARA_CAMBIAR,
      cuotas: {
        select: {
          valor_centavos: true,
          pagos: {
            where: { estado: 'APROBADO' },
            select: { monto_centavos: true },
          },
        },
      },
    },
  });
  const pagado = sumar(
    acuerdo.cuotas.flatMap((c) => c.pagos).map((p) => p.monto_centavos),
  );
  const completo = pagado >= totalDe(acuerdo.cuotas);
  if (acuerdo.estado === EstadoAcuerdoPago.VIGENTE && completo) {
    await pasarAcuerdoA(tx, acuerdo, EstadoAcuerdoPago.CUMPLIDO, SISTEMA);
    await avisarALosDos(
      tx,
      acuerdo.contrato_id,
      TipoAlerta.ACUERDO_CUMPLIDO,
      'Se pagó la última cuota del acuerdo de {unidad}. Quedó cumplido.',
    );
  }
  if (acuerdo.estado === EstadoAcuerdoPago.CUMPLIDO && !completo) {
    const otro = await tx.acuerdoPago.count({
      where: {
        contrato_id: acuerdo.contrato_id,
        estado: EstadoAcuerdoPago.VIGENTE,
      },
    });
    await pasarAcuerdoA(
      tx,
      acuerdo,
      otro > 0 ? EstadoAcuerdoPago.TERMINADO : EstadoAcuerdoPago.VIGENTE,
      SISTEMA,
      otro > 0 ? undefined : { cerrado_en: null },
    );
  }
}
