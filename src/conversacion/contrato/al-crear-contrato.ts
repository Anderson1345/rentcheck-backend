import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  type Contrato,
  MotivoCierreAnuncio,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { bloquearAnuncio } from '../../anuncio/bloquear-anuncio';
import { cerrarAnuncio } from '../../anuncio/cerrar-anuncio';
import { deArrendador } from '../../common/quien-mira';
import {
  type ClienteDeTransaccion,
  elArrendador,
} from '../../hecho/registrar-hecho';
import { bloquearQuienArrienda } from '../../mi-arriendo/bloquear-arriendo-propio';
import { avisarSiempre } from '../avisar';
import {
  bloquearCuentas,
  conversacionPropia,
  tomarParaEscribir,
} from '../conversacion-propia';
import {
  loVeQuienPregunto,
  SELECT_CONTRATO_QUE_VE,
  SELECT_CONTRATO_UNIDO,
  sigueEnPie,
  yaTieneContrato,
} from './contrato-unido';

type Nuevo = Pick<Contrato, 'id' | 'unidad_id' | 'arrendador_id'>;

/**
 * Va después de TODO `contrato.create`, en su transacción y con la unidad bloqueada, que es lo que también espera quien
 * publica: por eso nunca queda un anuncio abierto en una unidad que se acaba de arrendar. Si el contrato sale de una
 * conversación, las une: esa sigue abierta y las demás se cierran con «Ya se arrendó».
 */
export async function alCrearContrato(
  tx: ClienteDeTransaccion,
  contrato: Nuevo,
  conversacionId?: string,
): Promise<void> {
  const { id, unidad_id, arrendador_id } = contrato;
  // La baja de quien arrienda pudo terminar mientras este contrato esperaba: una cuenta cerrada no arrienda.
  if (!(await bloquearQuienArrienda(tx, arrendador_id))) {
    throw new NotFoundException('Unidad no encontrada');
  }
  if (conversacionId) {
    // Las cuentas antes que el anuncio, como quien pregunta o guarda: al revés se trabarían.
    await bloquearCuentas(
      tx,
      await conversacionPropia(tx, conversacionId, deArrendador(arrendador_id)),
    );
  }
  const anuncio = await tx.anuncio.findFirst({
    where: { unidad_id, cerrado_en: null },
    select: { id: true },
  });
  if (anuncio) await bloquearAnuncio(tx, anuncio.id);
  if (conversacionId) await unir(tx, contrato, conversacionId);
  if (anuncio) {
    await cerrarAnuncio(tx, anuncio.id, {
      motivo: MotivoCierreAnuncio.SE_ARRENDO,
      quien: elArrendador(arrendador_id),
      contratoId: id,
    });
  }
}

async function unir(
  tx: ClienteDeTransaccion,
  { id, unidad_id, arrendador_id }: Nuevo,
  conversacionId: string,
): Promise<void> {
  const conversacion = await tomarParaEscribir(
    tx,
    conversacionId,
    deArrendador(arrendador_id),
  );
  if (conversacion.unidad_id !== unidad_id) {
    throw new ConflictException({
      codigo: 'CONVERSACION_DE_OTRA_UNIDAD',
      mensaje: 'Esa conversación es por otra de tus unidades.',
    });
  }
  const anterior =
    conversacion.contrato_id === null
      ? null
      : await tx.contrato.findUnique({
          where: { id: conversacion.contrato_id },
          select: SELECT_CONTRATO_UNIDO,
        });
  if (sigueEnPie(anterior)) throw yaTieneContrato(anterior.id);
  await tx.conversacion.updateMany({
    where: { id: conversacionId },
    data: { contrato_id: id },
  });
  const unida = await tx.conversacion.findUniqueOrThrow({
    where: { id: conversacionId },
    select: {
      inquilino: { select: { id: true, cedula: true } },
      contrato: { select: SELECT_CONTRATO_QUE_VE },
    },
  });
  if (!loVeQuienPregunto(unida.contrato, unida.inquilino)) return;
  await avisarSiempre(tx, RolSolicitante.INQUILINO, conversacion, {
    tipo: TipoAlerta.CONTRATO_PARA_ACEPTAR,
    mensaje:
      'Ya está el contrato de un lugar que te interesa. Míralo completo y responde si estás de acuerdo.',
  });
}
