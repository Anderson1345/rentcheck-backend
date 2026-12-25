import { EstadoAcuerdoPago, type Prisma, TipoAlerta } from '@prisma/client';
import { alertarAlInquilinoDelContrato } from '../alerta/crear-alerta';
import { fechaDeAlerta } from '../alerta/textos-alerta';
import {
  cuotasConEstado,
  cuotaVencida,
  SELECT_ACUERDOS_PARA_CUENTA,
} from '../common/acuerdo-cuenta.util';
import { sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import type { PrismaService } from '../prisma/prisma.service';
import { avisarALosDos } from './revisar-acuerdo';

export const DIAS_ANTES_DE_LA_CUOTA = 3;

/**
 * Dos avisos por cuota, cada uno una sola vez: 3 días antes, a quien paga, y al vencerse, a los dos. Una con un
 * comprobante por revisar no está vencida todavía.
 */
export async function avisarCuotas(
  prisma: PrismaService,
  ahora: Date,
): Promise<{ por_vencer: number; vencidas: number }> {
  const hoy = hoyEnBogota(ahora);
  const cuotas = await prisma.cuotaAcuerdo.findMany({
    where: {
      acuerdo: { estado: EstadoAcuerdoPago.VIGENTE },
      vence: { lte: sumarDiasUTC(hoy, DIAS_ANTES_DE_LA_CUOTA) },
      vencida_avisada_en: null,
    },
    orderBy: [{ vence: 'asc' }, { id: 'asc' }],
    select: {
      ...SELECT_ACUERDOS_PARA_CUENTA.select.cuotas.select,
      recordada_en: true,
      acuerdo: { select: { contrato_id: true } },
    },
  });
  const hechos = { por_vencer: 0, vencidas: 0 };
  /** El aviso y su marca van juntos: si otra corrida lo marcó antes, no se repite. */
  const unaVez = (
    id: string,
    marca: 'recordada_en' | 'vencida_avisada_en',
    avisar: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ) =>
    prisma.$transaction(async (tx) => {
      const { count } = await tx.cuotaAcuerdo.updateMany({
        where: { id, [marca]: null },
        data: { [marca]: ahora },
      });
      if (count > 0) await avisar(tx);
      return count;
    });
  for (const cuota of cuotasConEstado(cuotas, hoy)) {
    const { contrato_id } = cuota.acuerdo;
    if (cuotaVencida(cuota)) {
      hechos.vencidas += await unaVez(cuota.id, 'vencida_avisada_en', (tx) =>
        avisarALosDos(
          tx,
          contrato_id,
          TipoAlerta.CUOTA_VENCIDA,
          `Se venció la cuota ${cuota.numero} del acuerdo de pago de {unidad} (${fechaDeAlerta(cuota.vence)}).`,
        ),
      );
    } else if (
      cuota.estado === 'PENDIENTE' &&
      cuota.vence >= hoy &&
      !cuota.recordada_en
    ) {
      hechos.por_vencer += await unaVez(cuota.id, 'recordada_en', (tx) =>
        alertarAlInquilinoDelContrato(tx, contrato_id, {
          tipo: TipoAlerta.CUOTA_POR_VENCER,
          mensaje: `La cuota ${cuota.numero} del acuerdo de pago de {unidad} vence el ${fechaDeAlerta(cuota.vence)}.`,
        }),
      );
    }
  }
  return hechos;
}
