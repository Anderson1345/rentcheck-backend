export const ESTADOS_PERIODO = [
  'PAGADO',
  'EN_REVISION',
  'PENDIENTE',
  'VENCIDO',
  'PARCIAL',
] as const;
export type EstadoPeriodo = (typeof ESTADOS_PERIODO)[number];

/** La misma regla para un mes y para la cuota de un acuerdo: vence al terminar el día de `limite`. */
export function estadoDeLoQueSeDebe(datos: {
  a_pagar: number;
  aprobado: number;
  por_revisar: boolean;
  limite: Date;
  hoy: Date;
}): EstadoPeriodo {
  if (datos.aprobado >= datos.a_pagar) return 'PAGADO';
  if (datos.por_revisar) return 'EN_REVISION';
  if (datos.hoy.getTime() <= datos.limite.getTime()) return 'PENDIENTE';
  return datos.aprobado > 0 ? 'PARCIAL' : 'VENCIDO';
}
