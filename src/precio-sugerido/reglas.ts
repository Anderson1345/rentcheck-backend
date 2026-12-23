import { type Ajuste, type Caracteristicas } from './tipos';

export const REGLAS = {
  version: '2026.12-1',
  porcentajes: {
    PARQUEADERO_DESCUBIERTO: 3,
    PARQUEADERO_CUBIERTO: 5,
    AMOBLADO_PARCIAL: 4,
    AMOBLADO_COMPLETO: 10,
    REMODELADO: 5,
    A_REMODELAR: -8,
    PISO_ALTO_SIN_ASCENSOR: -4,
    TRANSPORTE_CERCANO: 2,
    ZONA_COMUN: 1,
  },
  piso_alto: 4,
  maximo_zonas_comunes: 3,
  limite_ajustes: 20,
  rango: { ALTA: 8, MEDIA: 12, BAJA: 18 },
  redondeo_centavos: 1_000_000,
} as const;

/** Ajustes respaldados por las características conocidas, con sus porcentajes de la tabla. */
export function ajustesDe(c: Partial<Caracteristicas>): Ajuste[] {
  const p = REGLAS.porcentajes;
  const ajustes: Ajuste[] = [];
  if (c.parqueadero === 'DESCUBIERTO')
    ajustes.push({
      caracteristica: 'PARQUEADERO_DESCUBIERTO',
      porcentaje: p.PARQUEADERO_DESCUBIERTO,
    });
  if (c.parqueadero === 'CUBIERTO')
    ajustes.push({
      caracteristica: 'PARQUEADERO_CUBIERTO',
      porcentaje: p.PARQUEADERO_CUBIERTO,
    });
  if (c.amoblado === 'PARCIAL')
    ajustes.push({
      caracteristica: 'AMOBLADO_PARCIAL',
      porcentaje: p.AMOBLADO_PARCIAL,
    });
  if (c.amoblado === 'SI')
    ajustes.push({
      caracteristica: 'AMOBLADO_COMPLETO',
      porcentaje: p.AMOBLADO_COMPLETO,
    });
  if (c.estado === 'REMODELADO')
    ajustes.push({ caracteristica: 'REMODELADO', porcentaje: p.REMODELADO });
  if (c.estado === 'A_REMODELAR')
    ajustes.push({ caracteristica: 'A_REMODELAR', porcentaje: p.A_REMODELAR });
  if (c.piso != null && c.piso >= REGLAS.piso_alto && c.ascensor === 'NO')
    ajustes.push({
      caracteristica: 'PISO_ALTO_SIN_ASCENSOR',
      porcentaje: p.PISO_ALTO_SIN_ASCENSOR,
    });
  if (c.transporte_cercano === 'SI')
    ajustes.push({
      caracteristica: 'TRANSPORTE_CERCANO',
      porcentaje: p.TRANSPORTE_CERCANO,
    });
  const zonas = Math.min(
    new Set(c.zonas_comunes ?? []).size,
    REGLAS.maximo_zonas_comunes,
  );
  if (zonas > 0)
    ajustes.push({
      caracteristica: 'ZONAS_COMUNES',
      porcentaje: zonas * p.ZONA_COMUN,
    });
  return ajustes;
}

export function porcentajeTotal(ajustes: readonly Ajuste[]): number {
  const suma = ajustes.reduce((total, ajuste) => total + ajuste.porcentaje, 0);
  return Math.max(
    -REGLAS.limite_ajustes,
    Math.min(REGLAS.limite_ajustes, suma),
  );
}
