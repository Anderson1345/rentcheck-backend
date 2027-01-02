import { ConflictException } from '@nestjs/common';
import { EstadoPago, type Prisma } from '@prisma/client';
import { enAcuerdo } from '../common/acuerdo-cuenta.util';
import {
  periodosDeContrato,
  SELECT_PARA_CUENTA,
  sinPagar,
} from '../common/deuda-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  otrosCobrosDe,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import { saldoAnteriorDe } from '../common/saldo-anterior.util';
import { faltaDelMes } from '../common/valor-del-mes.util';
import { exigirSinPagosEnLinea } from '../pagos-en-linea/en-curso';
import { type Deuda, ordenarDeudas } from './plan-acuerdo';

type Cliente = Pick<
  Prisma.TransactionClient,
  'contrato' | 'pago' | 'intentoPagoEnLinea'
>;

/** Todo lo que se debe hoy y puede entrar en un acuerdo, de lo más viejo a lo más nuevo. */
export async function leerDeuda(db: Cliente, contratoId: string) {
  const contrato = await db.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: {
      ...SELECT_PARA_CUENTA,
      ...SELECT_OTROS_COBROS,
      saldo_anterior_centavos: true,
    },
  });
  const hoy = hoyEnBogota();
  const meses = sinPagar(periodosDeContrato(contrato, hoy)).map((p) => ({
    concepto: 'CANON' as const,
    periodo: p.periodo,
    cobro_arreglo_id: null,
    valor_centavos: faltaDelMes(p),
    desde: p.fecha_limite,
  }));
  const saldo = saldoAnteriorDe(contrato);
  const cobros = otrosCobrosDe(contrato).map((c) => ({
    concepto: 'ARREGLO' as const,
    periodo: null,
    cobro_arreglo_id: c.cobro_arreglo_id,
    valor_centavos: c.pendiente,
    desde: c.desde,
  }));
  const deudas = [
    ...(saldo
      ? [
          {
            concepto: 'SALDO_ANTERIOR' as const,
            periodo: null,
            cobro_arreglo_id: null,
            valor_centavos: saldo.pendiente,
            desde: contrato.fecha_inicio,
          },
        ]
      : []),
    ...meses,
    ...cobros,
  ]
    .filter((d) => d.valor_centavos > 0)
    .map((d): Deuda => ({
      ...d,
      en_acuerdo: enAcuerdo(contrato.acuerdos_pago, d, hoy) !== null,
    }));
  return { contrato, hoy, deudas: ordenarDeudas(deudas) };
}

/**
 * Mientras haya un pago sin responder no se sabe cuánto se debe. También uno en efectivo, el de cualquier cuota y el que se está
 * haciendo en línea.
 */
export async function exigirSinPagosPorRevisar(
  db: Cliente,
  contratoId: string,
  cubre: Pick<Deuda, 'concepto' | 'periodo' | 'cobro_arreglo_id'>[],
): Promise<void> {
  const pago = await db.pago.findFirst({
    where: {
      contrato_id: contratoId,
      estado: EstadoPago.PENDIENTE,
      OR: [
        { concepto: 'CUOTA_ACUERDO' },
        ...cubre.map(({ concepto, periodo, cobro_arreglo_id }) => ({
          concepto,
          ...(periodo ? { periodo } : {}),
          ...(cobro_arreglo_id ? { cobro_arreglo_id } : {}),
        })),
      ],
    },
    select: { id: true },
  });
  if (pago) {
    throw new ConflictException({
      codigo: 'PAGO_POR_REVISAR',
      mensaje:
        'Hay un pago sin responder de lo que cubre el acuerdo. Resuélvanlo primero.',
      detalles: { pago_id: pago.id },
    });
  }
  await exigirSinPagosEnLinea(db, contratoId, cubre, { cualquierCuota: true });
}
