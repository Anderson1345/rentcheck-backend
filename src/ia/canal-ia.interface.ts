import type { ProveedorIa } from './ia.config';
import type { LimiteProveedor } from './ritmo-proveedor';

/** Lo que el servicio le pide a un canal (un proveedor concreto). */
export interface SolicitudCanal {
  /** Identificador de la tarea (p. ej. `leer-comprobante`); el canal falso responde según él. */
  tarea: string;
  modelo: string;
  instruccionSistema: string;
  texto?: string;
  imagen?: { datos: Buffer; tipoMime: string };
  tiempoMaximoMs: number;
}

export interface RespuestaCanal {
  /** Texto crudo del modelo (se espera un objeto JSON). */
  texto: string;
  tokensEntrada?: number;
  tokensSalida?: number;
  /** Lo que queda del límite del proveedor, si lo informa. */
  limite?: LimiteProveedor;
}

export type TipoFalloIa =
  /** El proveedor no respondió dentro del tiempo máximo. */
  | 'TIEMPO'
  /** 429 del proveedor (cuota o ritmo). */
  | 'CUOTA'
  /** 5xx o error de red. */
  | 'SERVIDOR'
  /** Otro 4xx: clave inválida, solicitud rechazada… */
  | 'RECHAZADA'
  /** 2xx sin el cuerpo esperado. */
  | 'RESPUESTA_INVALIDA';

/**
 * Falla de un canal. El mensaje es genérico a propósito: nunca lleva la
 * clave, el contenido del usuario ni el texto que devolvió el proveedor.
 */
export class ErrorProveedorIa extends Error {
  constructor(
    readonly tipo: TipoFalloIa,
    mensaje: string,
    /** Espera pedida por el proveedor (Retry-After), en milisegundos. */
    readonly retryAfterMs?: number,
  ) {
    super(mensaje);
    this.name = 'ErrorProveedorIa';
  }
}

/** Canal por el que se llama a un modelo; se elige con `IA_PROVEEDOR`. */
export interface CanalIa {
  readonly proveedor: ProveedorIa;
  llamar(solicitud: SolicitudCanal): Promise<RespuestaCanal>;
}
