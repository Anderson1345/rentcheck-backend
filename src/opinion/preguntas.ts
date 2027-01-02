import type { Opinion, RolSolicitante } from '@prisma/client';

/** Lo que responde cada quien. Los nombres son las columnas de `Opinion`. De los pagos no se pregunta: ya están en los registros. */
export const PREGUNTAS = {
  /** Quien vivió ahí, sobre el lugar. */
  INQUILINO: ['agua', 'humedad', 'ruido', 'seguridad', 'arreglos'],
  /** Quien arrienda, sobre el arriendo. */
  ARRENDADOR: [
    'cuido_el_lugar',
    'aviso_los_danos',
    'convivencia',
    'devolucion',
    'comunicacion',
  ],
} as const satisfies Record<RolSolicitante, readonly (keyof Opinion)[]>;

export type PreguntaDelLugar = (typeof PREGUNTAS)['INQUILINO'][number];
export type PreguntaDelArriendo = (typeof PREGUNTAS)['ARRENDADOR'][number];
export type Pregunta = PreguntaDelLugar | PreguntaDelArriendo;

export const preguntasDe = (autor: RolSolicitante): readonly Pregunta[] =>
  PREGUNTAS[autor];
