import { ConflictException } from '@nestjs/common';
import { type Contrato, EstadoContrato, type Prisma } from '@prisma/client';
import {
  puedePasarA,
  SELECT_IDENTIDAD,
} from '../../contrato/vinculacion-contrato.service';

export const SELECT_CONTRATO_UNIDO = {
  id: true,
  estado: true,
  inquilino_id: true,
  vinculado_en: true,
} as const satisfies Prisma.ContratoSelect;

type Unido = Pick<Contrato, keyof typeof SELECT_CONTRATO_UNIDO>;

/** Uno cancelado ya no cuenta: la conversación queda libre para otro. */
export const sigueEnPie = <T extends Pick<Unido, 'estado'>>(
  contrato: T | null,
): contrato is T =>
  contrato !== null && contrato.estado !== EstadoContrato.CANCELADO;

/** Quien preguntó deja de verlo si otra cuenta lo tomó con el código: ya no es asunto suyo. */
export const esParaQuienPregunto = <T extends Unido>(
  contrato: T | null,
  inquilinoId: string,
): contrato is T =>
  sigueEnPie(contrato) &&
  (contrato.vinculado_en === null || contrato.inquilino_id === inquilinoId);

export const SELECT_CONTRATO_QUE_VE = {
  ...SELECT_CONTRATO_UNIDO,
  inquilino: { select: SELECT_IDENTIDAD },
} as const satisfies Prisma.ContratoSelect;
type QueVe = Prisma.ContratoGetPayload<{
  select: typeof SELECT_CONTRATO_QUE_VE;
}>;

/**
 * Además, que pueda llegar a ser suyo. Si se hizo a nombre de otra persona, con su cuenta o con otra cédula, nunca lo podría
 * aceptar, y el PDF le mostraría el nombre y la cédula de esa persona (R16).
 */
export const loVeQuienPregunto = <T extends QueVe>(
  contrato: T | null,
  cuenta: { id: string; cedula: string | null },
): contrato is T =>
  esParaQuienPregunto(contrato, cuenta.id) &&
  (contrato.inquilino_id === cuenta.id ||
    puedePasarA(cuenta, contrato.inquilino));

/** Lo que se dice de él en la lista y en el detalle. */
export const resumenDelUnido = ({ id, estado, vinculado_en }: Unido) => ({
  id,
  estado,
  aceptado_en: vinculado_en,
});

export const yaTieneContrato = (contratoId: string) =>
  new ConflictException({
    codigo: 'CONVERSACION_CON_CONTRATO',
    mensaje: 'De esta conversación ya salió un contrato.',
    detalles: { contrato_id: contratoId },
  });
