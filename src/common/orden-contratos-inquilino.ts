import { EstadoContrato } from '@prisma/client';

const RANGO: Partial<Record<EstadoContrato, number>> = {
  [EstadoContrato.ACTIVO]: 0,
  [EstadoContrato.PROGRAMADO]: 1,
};

interface ContratoOrdenable {
  estado: EstadoContrato;
  fecha_inicio: Date;
  creado_en: Date;
}

/**
 * Orden en que se le muestran sus contratos a un inquilino: primero el ACTIVO, luego los PROGRAMADOS por fecha de
 * inicio y al final el resto, del más reciente al más antiguo.
 */
export function compararContratosDelInquilino(
  a: ContratoOrdenable,
  b: ContratoOrdenable,
): number {
  const rangoA = RANGO[a.estado] ?? 2;
  const rangoB = RANGO[b.estado] ?? 2;
  if (rangoA !== rangoB) {
    return rangoA - rangoB;
  }
  if (a.estado === EstadoContrato.PROGRAMADO) {
    return a.fecha_inicio.getTime() - b.fecha_inicio.getTime();
  }
  return b.creado_en.getTime() - a.creado_en.getTime();
}
