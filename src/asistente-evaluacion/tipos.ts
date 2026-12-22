export type RolEvaluacion = 'ARRENDADOR' | 'INQUILINO';

export interface MensajeHistorialEval {
  autor: 'USUARIO' | 'ASISTENTE';
  texto: string;
}

export interface ExpectativaCaso {
  herramientasIncluyen?: string[];
  herramientasAlgunaDe?: string[];
  herramientasExcluyen?: string[];
  sinHerramientas?: boolean;
  textoContieneAlguno?: string[];
  textoNoContiene?: string[];
  /** Mínimo de botones, todos con etiqueta distinta. */
  botonesDistintos?: number;
}

export interface CasoEvaluacion {
  id: string;
  rol: RolEvaluacion;
  mensaje: string;
  historial?: MensajeHistorialEval[];
  esperado: ExpectativaCaso;
}

export interface RespuestaAsistenteEval {
  respuesta: string;
  acciones: unknown[];
  herramientas_usadas: string[];
}

export interface ResultadoCaso {
  id: string;
  ok: boolean;
  fallas: string[];
}
