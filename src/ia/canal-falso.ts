import {
  CanalIa,
  ErrorProveedorIa,
  RespuestaCanal,
  SolicitudCanal,
} from './canal-ia.interface';

/** Un objeto (se serializa), un texto (tal cual) o un ErrorProveedorIa (se lanza). */
type Contenido = string | object;
type Respuesta = Contenido | ((s: SolicitudCanal) => Contenido);

const TAREA_ASISTENTE = 'asistente-paso';

const sinTildes = (texto: string): string =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** El mensaje de la persona dentro del texto del orquestador (bloque MENSAJE_ACTUAL). */
function mensajeActual(texto: string): string {
  const bloque =
    /(?:^|\n)=== MENSAJE_ACTUAL[^\n]*\n([\s\S]*?)(?=\n=== |(?![\s\S]))/.exec(
      texto,
    );
  return (bloque ? bloque[1] : texto).trim();
}

/**
 * Modo demo del asistente (tarea `asistente-paso`), determinista y sin red: elige herramienta por palabras
 * clave del mensaje actual (sin distinguir tildes ni mayúsculas) y, con resultados de herramientas, responde
 * copiando la primera cifra *_cop. Solo mira el mensaje actual, no el historial.
 */
function pasoDemoAsistente(solicitud: SolicitudCanal): object {
  const texto = solicitud.texto ?? '';
  const marcaResultados = /(?:^|\n)=== RESULTADOS_HERRAMIENTAS/.exec(texto);
  if (marcaResultados) {
    const region = texto.slice(marcaResultados.index);
    const cifra = /_cop"\s*:\s*"(-?\$[\d.,]+)"/.exec(region)?.[1];
    return {
      tipo: 'RESPONDER',
      texto: cifra
        ? `Esto es lo que encontré: ${cifra}.`
        : 'Listo, revisé la información.',
    };
  }
  const mensaje = mensajeActual(texto);
  const normal = sinTildes(mensaje);
  const usa = (herramienta: string, parametros: object = {}) => ({
    tipo: 'USAR_HERRAMIENTA',
    herramienta,
    parametros,
  });
  if (/\b(mora|debe|deudor|moroso)/.test(normal)) return usa('resumen_panel');
  if (/\b(pagos?|validar|comprobante)/.test(normal)) {
    return usa('pagos_por_validar');
  }
  if (/\bcontrato/.test(normal)) {
    return usa(
      solicitud.instruccionSistema.includes('listar_contratos')
        ? 'listar_contratos'
        : 'mis_contratos',
    );
  }
  if (
    /\b(ley|legal|preaviso|deposito|subarr|reajuste|ipc|reparacion)/.test(
      normal,
    )
  ) {
    return usa('consultar_base_legal', { consulta: mensaje });
  }
  return {
    tipo: 'RESPONDER',
    texto:
      'Hola, puedo ayudarte con tus contratos, pagos y dudas sobre arriendos. ¿Qué necesitas?',
  };
}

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
    let elemento: Respuesta =
      solicitud.tarea === TAREA_ASISTENTE && !configuracion
        ? pasoDemoAsistente(solicitud)
        : {};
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
