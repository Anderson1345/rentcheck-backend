import { Logger } from '@nestjs/common';
import { type Prisma, RolSolicitante, TipoAlerta } from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../alerta/crear-alerta';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { bloquearCuentas } from '../conversacion/conversacion-propia';
import type { PrismaService } from '../prisma/prisma.service';
import { yaSalio } from './reglas-opinion';

const SIN_SALIR = { publicada_en: null, retirada_en: null } as const;

/** El mismo para las dos partes y para todos los casos: no dice quién opinó ni qué. */
const MENSAJE = 'Ya salieron las opiniones del arriendo de {unidad}.';

/**
 * Por aquí empieza TODO lo que cambia una opinión. Orden fijo: las cuentas y luego el contrato. Así, de dos que opinan a la
 * vez, la segunda ve a la primera, y una cuenta no se cierra en la mitad. Dice cuáles cuentas siguen abiertas.
 */
export async function tomarArriendo(
  tx: Prisma.TransactionClient,
  contratoId: string,
): Promise<Record<RolSolicitante, boolean>> {
  const partes = await tx.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: { arrendador_id: true, inquilino_id: true },
  });
  const abiertas = await bloquearCuentas(tx, partes);
  await bloquearContrato(tx, contratoId);
  return abiertas;
}

export async function avisarQueSalieron(
  tx: Prisma.TransactionClient,
  contratoId: string,
  a: Record<RolSolicitante, boolean>,
): Promise<void> {
  const tipo = TipoAlerta.OPINIONES_LISTAS;
  if (a.ARRENDADOR) {
    await alertarAlArrendadorDelContrato(tx, contratoId, tipo, MENSAJE);
  }
  if (a.INQUILINO) {
    await alertarAlInquilinoDelContrato(tx, contratoId, {
      tipo,
      mensaje: MENSAJE,
    });
  }
}

/** Marca las que esperaban en este arriendo. Dice si había alguna: solo entonces se avisa. */
export async function marcarQueSalieron(
  tx: Prisma.TransactionClient,
  contratoId: string,
  ahora: Date,
): Promise<boolean> {
  const { count } = await tx.opinion.updateMany({
    where: { contrato_id: contratoId, ...SIN_SALIR },
    data: { publicada_en: ahora },
  });
  return count > 0;
}

/**
 * Tarea del día: a los 14 días de la primera, sale sola. Ya se ve desde la medianoche (`yaSalio`); aquí se marca y se avisa.
 * Un arriendo que falle no detiene a los demás. Correrla otra vez no repite nada.
 */
export async function publicarOpiniones(
  prisma: PrismaService,
  ahora: Date,
): Promise<{ publicadas: number; errores: number }> {
  const esperando = await prisma.opinion.findMany({
    where: SIN_SALIR,
    select: {
      contrato_id: true,
      enviada_en: true,
      publicada_en: true,
      retirada_en: true,
    },
  });
  const resultado = { publicadas: 0, errores: 0 };
  for (const { contrato_id } of esperando.filter((o) => yaSalio(o, ahora))) {
    try {
      await prisma.$transaction(async (tx) => {
        const abiertas = await tomarArriendo(tx, contrato_id);
        // Pudo retirarse desde que se leyó, y la que espera ahora puede ser otra, recién enviada.
        const esperan = await tx.opinion.findMany({
          where: { contrato_id, ...SIN_SALIR },
        });
        if (!esperan.some((o) => yaSalio(o, ahora))) return;
        if (!(await marcarQueSalieron(tx, contrato_id, ahora))) return;
        await avisarQueSalieron(tx, contrato_id, abiertas);
        resultado.publicadas += 1;
      });
    } catch (error) {
      resultado.errores += 1;
      new Logger('Opiniones').error(
        'No se pudo publicar la opinión de un arriendo',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
  return resultado;
}
