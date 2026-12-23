import { EstadoContrato, type Prisma } from '@prisma/client';
import { normalizar } from '../asistente/borradores/conversacion';
import { sumarMesesUTC } from '../common/fechas-contrato.util';
import { fechaFinParaEstadoCuenta } from '../common/terminacion.util';
import type { Comparable } from './tipos';

/** Un contrato terminado sirve de referencia hasta 12 meses después de su fin efectivo. */
export const MESES_DE_VIGENCIA = 12;

const ESTADOS_TERMINADOS: EstadoContrato[] = [
  EstadoContrato.VENCIDO,
  EstadoContrato.TERMINADO_ANTICIPADAMENTE,
];

/** Sin inquilino, dirección ni id del contrato: el cálculo no los necesita. */
export const SELECT_CONTRATO_COMPARABLE = {
  unidad_id: true,
  canon_centavos: true,
  estado: true,
  fecha_inicio: true,
  fecha_fin: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  unidad: {
    select: {
      metros_cuadrados: true,
      inmueble: { select: { ciudad: true } },
    },
  },
} as const satisfies Prisma.ContratoSelect;

export type ContratoComparable = Prisma.ContratoGetPayload<{
  select: typeof SELECT_CONTRATO_COMPARABLE;
}>;

/**
 * Lo que la base ya puede descartar. El fin efectivo nunca pasa de `fecha_fin`, así que un contrato con
 * `fecha_fin` anterior al límite no puede contar; el resto lo decide `elegirComparablesPropios`.
 */
export function filtroEstadoComparable(hoy: Date): Prisma.ContratoWhereInput {
  return {
    OR: [
      { estado: EstadoContrato.ACTIVO },
      {
        estado: { in: ESTADOS_TERMINADOS },
        fecha_fin: { gte: sumarMesesUTC(hoy, -MESES_DE_VIGENCIA) },
      },
    ],
  };
}

/** Área de la base → number; null si falta o no es positiva (la API admite 0). */
export function areaPositiva(area: Prisma.Decimal | null): number | null {
  const numero = area === null ? 0 : area.toNumber();
  return Number.isFinite(numero) && numero > 0 ? numero : null;
}

const claveCiudad = (ciudad: string) =>
  normalizar(ciudad).trim().replace(/\s+/g, ' ');

/**
 * Comparables PROPIOS: uno por unidad (el contrato más reciente), en la misma ciudad (sin tildes ni mayúsculas).
 * Quien llama ya filtró por arrendador, tipo y uso.
 *
 * La unidad consultada solo cuenta si está desocupada: compararla con su propio contrato activo no informa.
 *
 * LÍMITE CONOCIDO: se usa `canon_centavos`, el canon vigente (o el último, si terminó), sin proyectarlo con IPC.
 * Un contrato terminado hace meses, o uno activo que no se ha reajustado, puede quedar algo por debajo del mercado.
 */
export function elegirComparablesPropios(
  contratos: readonly ContratoComparable[],
  consultada: { id: string; ciudad: string },
  hoy: Date,
): Comparable[] {
  const limite = sumarMesesUTC(hoy, -MESES_DE_VIGENCIA);
  const ciudad = claveCiudad(consultada.ciudad);
  const ocupada = contratos.some(
    (c) => c.unidad_id === consultada.id && c.estado === EstadoContrato.ACTIVO,
  );
  const porUnidad = new Map<string, ContratoComparable>();
  for (const c of contratos) {
    const vigente =
      c.estado === EstadoContrato.ACTIVO ||
      (ESTADOS_TERMINADOS.includes(c.estado) &&
        fechaFinParaEstadoCuenta(c) >= limite);
    if (
      !vigente ||
      c.canon_centavos <= 0 ||
      claveCiudad(c.unidad.inmueble.ciudad) !== ciudad ||
      (ocupada && c.unidad_id === consultada.id)
    )
      continue;
    const elegido = porUnidad.get(c.unidad_id);
    if (!elegido || c.fecha_inicio > elegido.fecha_inicio)
      porUnidad.set(c.unidad_id, c);
  }
  return [...porUnidad.values()].map((c) => ({
    origen: 'PROPIO',
    canon_centavos: c.canon_centavos,
    area_m2: areaPositiva(c.unidad.metros_cuadrados),
  }));
}
