import { ConflictException } from '@nestjs/common';
import { type Contrato, EstadoContrato, type Prisma } from '@prisma/client';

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
