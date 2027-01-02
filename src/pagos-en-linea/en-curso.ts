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

/**
 * 409 si se está pagando lo mismo en línea. Uno que ya pasó su hora no cuenta, aunque nadie lo haya marcado todavía. Se
 * comprueba con el contrato bloqueado: un intento nuevo espera ese mismo bloqueo.
 */
export async function exigirSinPagoEnLinea(
  cliente: Pick<Prisma.TransactionClient, 'intentoPagoEnLinea'>,
  contratoId: string,
  { concepto, periodo, cobro_arreglo_id, cuota_id }: LoQueSePaga,
  ahora = new Date(),
): Promise<void> {
  const enCurso = await cliente.intentoPagoEnLinea.count({
    where: {
      contrato_id: contratoId,
      concepto,
      periodo: concepto === ConceptoPago.CANON ? periodo : null,
      cobro_arreglo_id: cobro_arreglo_id ?? null,
      cuota_id: cuota_id ?? null,
      estado: { in: SIN_TERMINAR },
      vence_en: { gt: ahora },
    },
  });
  if (enCurso > 0) {
    throw new ConflictException({
      codigo: 'PAGO_EN_LINEA_EN_CURSO',
      mensaje:
        'Eso se está pagando en línea en este momento. Espera a que termine o a que se cancele.',
    });
  }
}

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
