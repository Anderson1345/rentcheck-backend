import { ConflictException } from '@nestjs/common';
import {
  ConceptoPago,
  EstadoIntentoPago,
  type IntentoPagoEnLinea,
  type Prisma,
} from '@prisma/client';
import { diaDeHecho } from '../hecho/hecho.tipos';
import {
  type ClienteDeTransaccion,
  type QuienHizo,
  registrarHecho,
  SISTEMA,
} from '../hecho/registrar-hecho';

/** Qué se paga: lo mismo que dice un pago. `periodo` solo cuenta si es un mes. */
export interface LoQueSePaga {
  concepto: ConceptoPago;
  periodo?: Date | null;
  cobro_arreglo_id?: string | null;
  cuota_id?: string | null;
}

export const SIN_TERMINAR: EstadoIntentoPago[] = [
  EstadoIntentoPago.CREADO,
  EstadoIntentoPago.EN_PROCESO,
];

/** Las columnas que dicen qué paga un intento. */
const mismaCosa = ({
  concepto,
  periodo,
  cobro_arreglo_id,
  cuota_id,
}: LoQueSePaga) => ({
  concepto,
  periodo: concepto === ConceptoPago.CANON ? periodo : null,
  cobro_arreglo_id: cobro_arreglo_id ?? null,
  cuota_id: cuota_id ?? null,
});

/** Uno que ya pasó su hora no cuenta, aunque nadie lo haya marcado todavía. */
const enCurso = (ahora: Date) =>
  ({
    estado: { in: SIN_TERMINAR },
    vence_en: { gt: ahora },
  }) satisfies Prisma.IntentoPagoEnLineaWhereInput;

/**
 * 409 si algo de eso se está pagando en línea; `cualquierCuota`, también si es una cuota. Se comprueba con el contrato
 * bloqueado: un intento nuevo espera ese mismo bloqueo.
 */
export async function exigirSinPagosEnLinea(
  cliente: Pick<Prisma.TransactionClient, 'intentoPagoEnLinea'>,
  contratoId: string,
  cuales: LoQueSePaga[],
  { ahora = new Date(), cualquierCuota = false } = {},
): Promise<void> {
  const cuantos = await cliente.intentoPagoEnLinea.count({
    where: {
      contrato_id: contratoId,
      ...enCurso(ahora),
      OR: [
        ...cuales.map(mismaCosa),
        ...(cualquierCuota ? [{ concepto: ConceptoPago.CUOTA_ACUERDO }] : []),
      ],
    },
  });
  if (cuantos > 0) {
    throw new ConflictException({
      codigo: 'PAGO_EN_LINEA_EN_CURSO',
      mensaje:
        'Eso se está pagando en línea en este momento. Espera a que termine o a que se cancele.',
    });
  }
}

/** Hay otro intento de pagar lo mismo que no ha terminado. */
export const otroEnCurso = async (
  tx: ClienteDeTransaccion,
  intento: IntentoPagoEnLinea,
): Promise<boolean> =>
  (await tx.intentoPagoEnLinea.count({
    where: {
      contrato_id: intento.contrato_id,
      id: { not: intento.id },
      ...mismaCosa(intento),
      ...enCurso(new Date()),
    },
  })) > 0;

export const intentoEnHecho = ({
  concepto,
  periodo,
  valor_centavos,
}: Pick<IntentoPagoEnLinea, 'concepto' | 'periodo' | 'valor_centavos'>) => ({
  concepto,
  ...(periodo && { periodo: diaDeHecho(periodo) }),
  valor_centavos,
});

/** Un intento sin terminar que no pasó: rechazado, vencido o cancelado. Quien llama ya bloqueó el contrato. */
export async function noPaso(
  tx: ClienteDeTransaccion,
  intento: IntentoPagoEnLinea,
  estado: 'RECHAZADO' | 'VENCIDO',
  {
    quien = SISTEMA,
    cancelado = false,
    transaccion_id,
  }: {
    quien?: QuienHizo;
    cancelado?: boolean;
    transaccion_id?: string | null;
  } = {},
): Promise<boolean> {
  const ahora = new Date();
  const { count } = await tx.intentoPagoEnLinea.updateMany({
    where: { id: intento.id, estado: intento.estado },
    data: {
      estado,
      resuelto_en: ahora,
      codigo_hash: null,
      ...(cancelado && { cancelado_en: ahora }),
      ...(transaccion_id && { transaccion_id }),
    },
  });
  if (count === 0) return false;
  await registrarHecho(tx, {
    tipo: 'PAGO_EN_LINEA_NO_PASO',
    contrato_id: intento.contrato_id,
    quien,
    antes: null,
    despues: {
      ...intentoEnHecho(intento),
      estado,
      ...(cancelado && { cancelado: true as const }),
    },
  });
  return true;
}

/** Marca VENCIDO lo que pasó su hora sin terminar. Quien llama ya bloqueó el contrato. */
export async function vencerLosQuePasaron(
  tx: ClienteDeTransaccion,
  where: { contrato_id: string; id?: string },
  ahora: Date,
): Promise<number> {
  const pasados = await tx.intentoPagoEnLinea.findMany({
    where: { ...where, estado: { in: SIN_TERMINAR }, vence_en: { lte: ahora } },
    orderBy: { creado_en: 'asc' },
  });
  let cuantos = 0;
  for (const intento of pasados) {
    if (await noPaso(tx, intento, 'VENCIDO')) cuantos += 1;
  }
  return cuantos;
}
