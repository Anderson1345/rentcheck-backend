import { ConflictException } from '@nestjs/common';
import {
  EstadoPago,
  MedioHecho,
  RespuestaInquilinoPago,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  vinculosDelPago,
} from '../../alerta/crear-alerta';
import { elPago, type PagoQueSeNombra } from '../../alerta/textos-alerta';
import {
  ClienteDeTransaccion,
  QuienHizo,
  registrarHecho,
} from '../../hecho/registrar-hecho';
import {
  abrirDesacuerdo,
  agregarVersion,
  cerrarDesacuerdo,
  desacuerdoAbierto,
  medioDe,
} from './desacuerdo';

/** Lo que hay que saber de un pago para decidir si se puede responder. */
export interface PagoPorResponder {
  estado: EstadoPago;
  registrado_por: RolSolicitante;
  respuesta_inquilino: RespuestaInquilinoPago | null;
  respondido_medio: MedioHecho | null;
}

/**
 * Por qué no se puede responder, o null si se puede. Solo se responde un pago aprobado que anotó el arrendador, y una
 * vez; pero la respuesta de la cuenta manda sobre la de un enlace, que pudo abrir cualquiera.
 */
export function impedimentoParaResponder(
  pago: PagoPorResponder,
  medio: MedioHecho,
): ConflictException | null {
  if (
    pago.registrado_por !== RolSolicitante.ARRENDADOR ||
    pago.estado !== EstadoPago.APROBADO
  ) {
    return new ConflictException({
      codigo: 'PAGO_NO_ADMITE_RESPUESTA',
      mensaje:
        'Solo se puede responder un pago aprobado que anotó quien arrienda.',
    });
  }
  const corrigeUnEnlace =
    medio === MedioHecho.APP && pago.respondido_medio === MedioHecho.ENLACE;
  if (pago.respuesta_inquilino !== null && !corrigeUnEnlace) {
    return new ConflictException({
      codigo: 'PAGO_YA_RESPONDIDO',
      mensaje: 'Este pago ya se respondió.',
    });
  }
  return null;
}

/**
 * El inquilino dice si el pago que anotó el arrendador está bien, desde su cuenta o desde un enlace privado. No cambia
 * la cuenta. Quien llama ya bloqueó el contrato.
 */
export async function responderPago(
  tx: ClienteDeTransaccion,
  pago: PagoQueSeNombra & { id: string; contrato_id: string },
  quien: QuienHizo,
  { respuesta, texto }: { respuesta: RespuestaInquilinoPago; texto?: string },
): Promise<void> {
  const medio = medioDe(quien);
  const actual = await tx.pago.findUniqueOrThrow({
    where: { id: pago.id },
    select: {
      estado: true,
      registrado_por: true,
      respuesta_inquilino: true,
      respondido_medio: true,
    },
  });
  const impedimento = impedimentoParaResponder(actual, medio);
  if (impedimento) {
    throw impedimento;
  }
  const { count } = await tx.pago.updateMany({
    where: { id: pago.id, ...actual },
    data: {
      respuesta_inquilino: respuesta,
      respondido_en: new Date(),
      respondido_medio: medio,
    },
  });
  if (count === 0) {
    throw new ConflictException({
      codigo: 'PAGO_YA_RESPONDIDO',
      mensaje: 'Este pago ya se respondió.',
    });
  }
  await registrarHecho(tx, {
    tipo: 'PAGO_RESPONDIDO',
    contrato_id: pago.contrato_id,
    pago_id: pago.id,
    quien,
    antes: { respuesta: actual.respuesta_inquilino },
    despues: { respuesta },
  });

  const avisar = (tipo: TipoAlerta, mensaje: string) =>
    alertarAlArrendadorDelContrato(
      tx,
      pago.contrato_id,
      tipo,
      mensaje,
      vinculosDelPago(pago),
    );
  // Solo puede haber uno abierto si antes se respondió «No fue así» desde un enlace.
  const abierto = await desacuerdoAbierto(tx, pago.id);
  if (respuesta === RespuestaInquilinoPago.CONFIRMO) {
    if (abierto) {
      await cerrarDesacuerdo(tx, abierto, 'SI_FUE_ASI', quien);
      await avisar(
        TipoAlerta.DESACUERDO_RESUELTO,
        `Se cerró el desacuerdo sobre ${elPago(pago)} ({unidad}).`,
      );
    }
    return;
  }
  if (!abierto) {
    await abrirDesacuerdo(tx, {
      contrato_id: pago.contrato_id,
      pago_id: pago.id,
      tipo: 'NO_LO_ENTREGUE',
      abierto_por: RolSolicitante.INQUILINO,
      quien,
      versiones: [{ autor: RolSolicitante.INQUILINO, texto }],
    });
    await avisar(
      TipoAlerta.DESACUERDO_ABIERTO,
      `En {unidad} dicen que ${elPago(pago)} que anotaste no fue así. Mira lo que cuentan.`,
    );
  } else if (texto) {
    await agregarVersion(
      tx,
      abierto,
      { autor: RolSolicitante.INQUILINO, texto },
      quien,
    );
    await avisar(
      TipoAlerta.DESACUERDO_NUEVA_VERSION,
      `Hay algo nuevo en el desacuerdo sobre ${elPago(pago)} ({unidad}).`,
    );
  }
}
