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
  /** Tipo del borrador; NINGUNO exige que no venga. */
  borrador?: 'CONTRATO' | 'COBROS' | 'ARREGLO' | 'NINGUNO';
  /** Ruta dentro del borrador ("datos.canon_centavos") → patrón de su valor; null es "null". */
  borradorDatos?: Record<string, string>;
  /** Al menos uno de estos avisos en el borrador. */
  borradorAvisosAlguno?: string[];
  /** Al menos una tarjeta de alguno de estos tipos. */
  tarjetasAlguna?: ('CIFRAS' | 'BARRAS' | 'LISTA')[];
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
  /** Desde IA2-B2; un backend anterior no los trae. */
  tarjetas?: unknown[];
  borrador?: unknown;
}

export interface ResultadoCaso {
  id: string;
  ok: boolean;
  fallas: string[];
}
