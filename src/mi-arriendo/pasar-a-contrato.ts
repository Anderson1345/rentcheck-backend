import { ConflictException } from '@nestjs/common';
import {
  ConceptoPago,
  EstadoContrato,
  EstadoPago,
  Prisma,
  RespuestaInquilinoPago,
  RolSolicitante,
} from '@prisma/client';
import {
  periodosDelContrato,
  recalcularEstadoPagoContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import { SELECT_OTROS_COBROS } from '../common/otros-cobros.util';
import type { ArriendoExistenteService } from '../contrato/arriendo-existente.service';
import type { RegistrarExistenteDto } from '../contrato/dto/arriendo-existente.dto';
import { pagoEnHecho } from '../hecho/hecho.tipos';
import {
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { responderPago } from '../pago/desacuerdo/responder-pago';
import { periodoParaPago } from '../pago/resolver-periodo-pago';
import type { PagoPropioLeido } from './vista-mi-arriendo';

/**
 * El arriendo propio pasa a ser un contrato (BK2 G7), todo en la transacción de quien llama: si algo falla no queda
 * contrato, pagos ni vínculo. Son las reglas de siempre: el contrato se crea como uno que ya existía y cada pago entra
 * como uno que anotó quien arrienda y que quien vive ahí ya dijo que está bien.
 */
export async function pasarAContrato(
  tx: Prisma.TransactionClient,
  arriendos: ArriendoExistenteService,
  dto: RegistrarExistenteDto,
  aceptados: PagoPropioLeido[],
  quienes: { arriendoId: string; arrendadorId: string; inquilinoId: string },
): Promise<{ contratoId: string; pagos: string[] }> {
  const { arriendoId, arrendadorId, inquilinoId } = quienes;
  if (dto.unidad_id) {
    const yaTiene = await tx.contrato.findFirst({
      where: {
        unidad_id: dto.unidad_id,
        arrendador_id: arrendadorId,
        inquilino_id: inquilinoId,
        vinculado_en: { not: null },
        estado: { not: EstadoContrato.CANCELADO },
      },
      select: { id: true },
    });
    if (yaTiene) {
      throw new ConflictException({
        codigo: 'YA_TIENE_CONTRATO',
        mensaje: 'Esa persona ya tiene un arriendo en esa unidad.',
      });
    }
  }
  const contratoId = await arriendos.crearVinculado(
    tx,
    dto,
    arrendadorId,
    inquilinoId,
  );
  const pagos: string[] = [];
  for (const propio of aceptados) {
    pagos.push(await pasarPago(tx, contratoId, propio, quienes));
  }
  await recalcularEstadoPagoContrato(tx, contratoId);
  await tx.arriendoPropio.update({
    where: { id: arriendoId },
    data: {
      estado: 'PASO_A_CONTRATO',
      contrato_id: contratoId,
      terminado_en: new Date(),
    },
    select: { id: true },
  });
  return { contratoId, pagos };
}

async function pasarPago(
  tx: Prisma.TransactionClient,
  contratoId: string,
  propio: PagoPropioLeido,
  quienes: { arrendadorId: string; inquilinoId: string },
): Promise<string> {
  const contrato = await tx.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: { ...SELECT_PARA_ESTADO_CUENTA, ...SELECT_OTROS_COBROS },
  });
  const periodo = periodoParaPago(
    contrato,
    periodosDelContrato(contrato),
    {
      fecha: propio.fecha,
      periodo: propio.mes,
      concepto: ConceptoPago.CANON,
      monto_centavos: propio.valor_centavos,
    },
    RolSolicitante.ARRENDADOR,
  );
  const pago = await tx.pago.create({
    data: {
      arrendador_id: quienes.arrendadorId,
      contrato_id: contratoId,
      monto_centavos: propio.valor_centavos,
      fecha_reportada: propio.fecha,
      periodo,
      concepto: ConceptoPago.CANON,
      estado: EstadoPago.APROBADO,
      resuelto_en: new Date(),
      medio: propio.medio,
      registrado_por: RolSolicitante.ARRENDADOR,
    },
  });
  await registrarHecho(tx, {
    tipo: 'PAGO_ANOTADO',
    contrato_id: contratoId,
    pago_id: pago.id,
    quien: elArrendador(quienes.arrendadorId),
    antes: null,
    despues: pagoEnHecho(pago),
  });
  await responderPago(tx, pago, elInquilino(quienes.inquilinoId), {
    respuesta: RespuestaInquilinoPago.CONFIRMO,
  });
  await tx.pagoPropio.update({
    where: { id: propio.id },
    data: { pago_id: pago.id },
    select: { id: true },
  });
  return pago.id;
}
