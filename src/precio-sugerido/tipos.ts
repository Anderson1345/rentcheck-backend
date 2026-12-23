import type { RespuestaTopeCanon } from '../tope-canon/resolver-tope-unidad';

export const PARQUEADEROS = [
  'NINGUNO',
  'DESCUBIERTO',
  'CUBIERTO',
  'NO_DICE',
] as const;
export const AMOBLADOS = ['NO', 'PARCIAL', 'SI', 'NO_DICE'] as const;
export const ESTADOS = [
  'A_REMODELAR',
  'NORMAL',
  'REMODELADO',
  'NO_DICE',
] as const;
export const RESPUESTAS = ['SI', 'NO', 'NO_DICE'] as const;
export const ZONAS_COMUNES = [
  'VIGILANCIA',
  'GIMNASIO',
  'PISCINA',
  'SALON',
  'PARQUE',
] as const;

export interface Caracteristicas {
  parqueadero: (typeof PARQUEADEROS)[number];
  amoblado: (typeof AMOBLADOS)[number];
  estado: (typeof ESTADOS)[number];
  ascensor: (typeof RESPUESTAS)[number];
  piso: number | null;
  zonas_comunes: (typeof ZONAS_COMUNES)[number][];
  transporte_cercano: (typeof RESPUESTAS)[number];
  incluye_administracion: (typeof RESPUESTAS)[number];
  incluye_servicios: (typeof RESPUESTAS)[number];
  no_entendido: string[];
}

export const ORIGENES_COMPARABLE = ['PROPIO', 'DECLARADO'] as const;
export type OrigenComparable = (typeof ORIGENES_COMPARABLE)[number];

export interface Comparable {
  origen: OrigenComparable;
  canon_centavos: number;
  area_m2: number | null;
}

export interface EntradaEstimacion {
  area_m2: number | null;
  /** Filtrados y actualizados por quien llama al motor. */
  comparables: readonly Comparable[];
  caracteristicas: Partial<Caracteristicas>;
  tope: RespuestaTopeCanon;
  anio_actual: number;
}

export const CONFIANZAS = ['ALTA', 'MEDIA', 'BAJA', 'SIN_DATOS'] as const;
export type Confianza = (typeof CONFIANZAS)[number];

export enum AdvertenciaEstimacion {
  ES_ESTIMACION_NO_AVALUO = 'ES_ESTIMACION_NO_AVALUO',
  COMPARABLES_DECLARADOS = 'COMPARABLES_DECLARADOS',
  INCLUYE_ADMINISTRACION = 'INCLUYE_ADMINISTRACION',
  INCLUYE_SERVICIOS = 'INCLUYE_SERVICIOS',
  AJUSTADO_AL_TOPE_LEGAL = 'AJUSTADO_AL_TOPE_LEGAL',
}

export interface Ancla {
  origen: OrigenComparable;
  /** Número de comparables entregados de este origen. */
  cantidad: number;
  /** Peso del origen en la combinación (de 0 a 1). */
  peso: number;
}

export const CARACTERISTICAS_AJUSTE = [
  'PARQUEADERO_DESCUBIERTO',
  'PARQUEADERO_CUBIERTO',
  'AMOBLADO_PARCIAL',
  'AMOBLADO_COMPLETO',
  'REMODELADO',
  'A_REMODELAR',
  'PISO_ALTO_SIN_ASCENSOR',
  'TRANSPORTE_CERCANO',
  'ZONAS_COMUNES',
] as const;
export type CaracteristicaAjuste = (typeof CARACTERISTICAS_AJUSTE)[number];

export interface Ajuste {
  caracteristica: CaracteristicaAjuste;
  porcentaje: number;
}

export interface ResultadoEstimacion {
  version_reglas: string;
  rango: { minimo_centavos: number; maximo_centavos: number } | null;
  sugerido_centavos: number | null;
  tope_legal: RespuestaTopeCanon;
  confianza: Confianza;
  anclas: Ancla[];
  ajustes: Ajuste[];
  advertencias: AdvertenciaEstimacion[];
}
