import { type Prisma, TipoPlantillaContrato } from '@prisma/client';
import { sumarDiasUTC } from './fechas-contrato.util';
import { limiteDeAviso } from './limite-aviso.util';

/** Desde cuántos días antes del fin sale un contrato en «por decidir» (BK1 F12). */
export const DIAS_PARA_DECIDIR = 150;
/** Cuántos días antes de la fecha límite se avisa, una vez por fecha de fin. */
export const DIAS_AVISO_POR_DECIDIR = 15;

/** Activos, cerca de su fin y sin nada decidido: ni aviso de no seguir ni una terminación ya acordada. */
export const contratosPorDecidir = (hoy: Date) =>
  ({
    estado: 'ACTIVO',
    fecha_fin: { gte: hoy, lte: sumarDiasUTC(hoy, DIAS_PARA_DECIDIR) },
    terminacionAnticipadaConfirmadaEn: null,
    // Un aviso cancelado es como no tener ninguno.
    NOT: { aviso_no_renovacion: { is: { cancelado_en: null } } },
  }) satisfies Prisma.ContratoWhereInput;

interface Plazo {
  fecha_fin: Date;
  tipo_plantilla: TipoPlantillaContrato;
}

/** Primero lo que se vence antes; lo que no tiene fecha límite va por su fecha de fin. */
export function ordenarPorDecidir<T extends Plazo & { id: string }>(
  contratos: T[],
): T[] {
  const clave = (c: T) => (limiteDeAviso(c) ?? c.fecha_fin).getTime();
  return [...contratos].sort(
    (a, b) => clave(a) - clave(b) || a.id.localeCompare(b.id),
  );
}

/** Lo que va en el Panel. La fecha más cercana es la próxima que no ha pasado; `null` si no hay. */
export function resumenPorDecidir(contratos: Plazo[], hoy: Date) {
  const limites = contratos
    .map((c) => limiteDeAviso(c)?.getTime())
    .filter((t) => t !== undefined && t >= hoy.getTime()) as number[];
  return {
    cantidad: contratos.length,
    fecha_limite_mas_cercana:
      limites.length === 0
        ? null
        : new Date(Math.min(...limites)).toISOString().slice(0, 10),
  };
}
