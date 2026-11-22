import {
  CanalIa,
  ErrorProveedorIa,
  RespuestaCanal,
  SolicitudCanal,
} from './canal-ia.interface';

/** Un objeto (se serializa), un texto (tal cual) o un ErrorProveedorIa (se lanza). */
type Contenido = string | object;
type Respuesta = Contenido | ((s: SolicitudCanal) => Contenido);

/**
 * Canal de IA sin red (`IA_PROVEEDOR=falso`): determinista y configurable por tarea. Sin configurar
 * una tarea responde `{}`. Una configuración puede ser un objeto (se serializa), un texto (tal cual),
 * una función de la solicitud, un `ErrorProveedorIa` (se lanza) o una LISTA de cualquiera de esos
 * (una por llamada; la última se repite). Guarda las solicitudes en `llamadas`.
 */
export class CanalIaFalso implements CanalIa {
  readonly proveedor = 'falso' as const;
  readonly llamadas: SolicitudCanal[] = [];
  private readonly configuradas = new Map<
    string,
    { elementos: Respuesta[]; siguiente: number }
  >();

  configurar(tarea: string, respuesta: Respuesta | Respuesta[]): void {
    const elementos: Respuesta[] = Array.isArray(respuesta)
      ? (respuesta as Respuesta[])
      : [respuesta];
    this.configuradas.set(tarea, { elementos, siguiente: 0 });
  }

  /** Atajo: toda llamada de la tarea falla con ese error. */
  fallar(tarea: string, error: ErrorProveedorIa): void {
    this.configurar(tarea, error);
  }

  reiniciar(): void {
    this.configuradas.clear();
    this.llamadas.length = 0;
  }

  llamar(solicitud: SolicitudCanal): Promise<RespuestaCanal> {
    this.llamadas.push(solicitud);
    const configuracion = this.configuradas.get(solicitud.tarea);
    let elemento: Respuesta = {};
    if (configuracion && configuracion.elementos.length > 0) {
      const indice = Math.min(
        configuracion.siguiente,
        configuracion.elementos.length - 1,
      );
      configuracion.siguiente += 1;
      elemento = configuracion.elementos[indice];
    }
    const resuelta =
      typeof elemento === 'function'
        ? (elemento as (s: SolicitudCanal) => Contenido)(solicitud)
        : elemento;
    if (resuelta instanceof ErrorProveedorIa) return Promise.reject(resuelta);
    return Promise.resolve({
      texto: typeof resuelta === 'string' ? resuelta : JSON.stringify(resuelta),
    });
  }
}
