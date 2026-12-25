/** Token de inyección del canal de avisos al celular (se sustituye en las pruebas). */
export const CANAL_PUSH = Symbol('CANAL_PUSH');

/** Cuántos mensajes acepta el proveedor en una petición. */
export const MAXIMO_POR_GRUPO = 100;

export interface MensajePush {
  /** Código del dispositivo. Nunca va a un registro ni a un error. */
  para: string;
  titulo: string;
  cuerpo: string;
  alerta_id: string;
}

/**
 * Qué pasó con un mensaje. SIN_DISPOSITIVO: la app ya no está en ese celular. DEMASIADOS: hay que esperar y repetir.
 * RECHAZADO: repetirlo no sirve.
 */
export type ErrorDeMensaje = 'SIN_DISPOSITIVO' | 'DEMASIADOS' | 'RECHAZADO';

export type ResultadoEnvio =
  { ok: true; ticket: string } | { ok: false; error: ErrorDeMensaje };

export type ReciboPush = { ok: true } | { ok: false; error: ErrorDeMensaje };

/** Canal por el que salen los avisos al celular; se elige con `PUSH_PROVEEDOR`. */
export interface CanalPush {
  /** false solo en `desactivado`: no se despacha nada. */
  disponible(): boolean;
  /** Hasta `MAXIMO_POR_GRUPO` mensajes; un resultado por mensaje, en el mismo orden. */
  enviar(mensajes: MensajePush[]): Promise<ResultadoEnvio[]>;
  /** Lo que el proveedor ya sabe de cada ticket; los que faltan todavía no tienen respuesta. */
  recibos(tickets: string[]): Promise<Map<string, ReciboPush>>;
}

/** El grupo entero no salió. `reintentable` solo si es seguro que el proveedor no lo aceptó. */
export class FalloPush extends Error {
  constructor(
    mensaje: string,
    readonly reintentable: boolean,
  ) {
    super(mensaje);
  }
}
