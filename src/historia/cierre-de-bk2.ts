import {
  EstadoAcuerdoPago,
  EstadoCobroArreglo,
  EstadoPago,
  type Prisma,
  SentidoCobroArreglo,
} from '@prisma/client';
import {
  cuotasConEstado,
  SELECT_ACUERDOS_PARA_CUENTA,
} from '../common/acuerdo-cuenta.util';
import { sumarMesesUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import { sumar } from '../common/sumar';
import type { LoNuevoDelCierreDto } from './dto/historia.dto';

const dia = (fecha: Date) => fecha.toISOString().slice(0, 10);
const SELECT_CUOTA = SELECT_ACUERDOS_PARA_CUENTA.select.cuotas.select;

const deLaPrueba = (
  pagos: {
    monto_centavos: number;
    es_de_prueba: boolean;
    estado?: EstadoPago;
  }[],
) =>
  sumar(
    pagos
      .filter((p) => p.es_de_prueba && p.estado !== EstadoPago.PENDIENTE)
      .map((p) => p.monto_centavos),
  );

/**
 * Lo que un mes puede tener desde BK2 (G8): descuentos del canon, cobros de arreglos, cuotas de un acuerdo y entregas. Va
 * aparte para que un mes sin nada de esto conserve la huella que ya aceptaron.
 */
export async function loNuevoDelMes(
  db: Prisma.TransactionClient,
  contratoId: string,
  mes: Date,
): Promise<LoNuevoDelCierreDto> {
  const siguiente = sumarMesesUTC(mes, 1);
  const instantes = {
    gte: inicioDelDiaBogota(mes),
    lt: inicioDelDiaBogota(siguiente),
  };
  const descuentos = await db.descuentoCanon.findMany({
    where: { contrato_id: contratoId, periodo: mes, quitado_en: null },
    orderBy: { id: 'asc' },
    select: {
      cobro_id: true,
      valor_centavos: true,
      cobro: { select: { solicitud_id: true } },
    },
  });
  const cobros = await db.cobroArreglo.findMany({
    where: {
      contrato_id: contratoId,
      sentido: SentidoCobroArreglo.LO_PAGA_EL_INQUILINO,
      // Uno que después se perdonó sigue en el mes en que se aceptó: ese cierre conserva su huella.
      estado: {
        in: [EstadoCobroArreglo.ACEPTADO, EstadoCobroArreglo.PERDONADO],
      },
      cerrado_en: instantes,
    },
    orderBy: [{ cerrado_en: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      solicitud_id: true,
      valor_centavos: true,
      pagos: {
        where: { estado: EstadoPago.APROBADO },
        select: { monto_centavos: true, es_de_prueba: true },
      },
    },
  });
  const cuotas = await db.cuotaAcuerdo.findMany({
    where: {
      vence: { gte: mes, lt: siguiente },
      acuerdo: {
        contrato_id: contratoId,
        aceptado_en: { not: null },
      },
    },
    orderBy: [{ vence: 'asc' }, { id: 'asc' }],
    select: {
      ...SELECT_CUOTA,
      pagos: {
        ...SELECT_CUOTA.pagos,
        select: { ...SELECT_CUOTA.pagos.select, es_de_prueba: true },
      },
      acuerdo_id: true,
      acuerdo: { select: { estado: true } },
    },
  });
  const actas = await db.actaEntrega.findMany({
    where: { contrato_id: contratoId, enviada_en: instantes },
    orderBy: [{ enviada_en: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      momento: true,
      version: true,
      estado: true,
      enviada_en: true,
      respondida_en: true,
    },
  });
  return {
    descuentos: descuentos.map(({ cobro, ...d }) => ({
      ...d,
      solicitud_id: cobro.solicitud_id,
    })),
    cobros: cobros.map(({ id, pagos, ...c }) => ({
      cobro_id: id,
      ...c,
      pagado_centavos: sumar(pagos.map((p) => p.monto_centavos)),
      pagado_de_prueba_centavos: deLaPrueba(pagos),
    })),
    // De un acuerdo que se dejó antes, solo las que se alcanzaron a pagar: lo demás volvió a sus meses.
    cuotas: cuotasConEstado(cuotas, hoyEnBogota())
      .filter(
        (c) =>
          c.pagado_centavos > 0 ||
          c.acuerdo.estado === EstadoAcuerdoPago.VIGENTE ||
          c.acuerdo.estado === EstadoAcuerdoPago.CUMPLIDO,
      )
      .map((c) => ({
        acuerdo_id: c.acuerdo_id,
        cuota_id: c.id,
        numero: c.numero,
        valor_centavos: c.valor_centavos,
        pagado_centavos: c.pagado_centavos,
        pagado_de_prueba_centavos: deLaPrueba(c.pagos),
        vence: dia(c.vence),
        estado: c.estado,
      })),
    entregas: actas.map(({ id, enviada_en, respondida_en, ...a }) => ({
      acta_id: id,
      ...a,
      enviada: dia(hoyEnBogota(enviada_en!)),
      respondida: respondida_en && dia(hoyEnBogota(respondida_en)),
    })),
  };
}

/** Lo que va en la huella: una lista vacía no cuenta, para que un mes de antes tenga la que ya aceptaron. */
export const soloLoQueHay = (
  nuevo: LoNuevoDelCierreDto,
): Partial<LoNuevoDelCierreDto> =>
  Object.fromEntries(
    (Object.entries(nuevo) as [string, unknown[]][]).filter(
      ([, lista]) => lista.length > 0,
    ),
  );
