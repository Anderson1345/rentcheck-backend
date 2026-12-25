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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Los resultados de herramientas del texto del orquestador (un JSON por línea, tras su marca). */
function resultadosDelTexto(
  texto: string,
  desde: number,
): { herramienta: string; ok: boolean; datos: unknown }[] {
  const salida: { herramienta: string; ok: boolean; datos: unknown }[] = [];
  for (const linea of texto.slice(desde).split('\n')) {
    if (!linea.startsWith('{')) continue;
    try {
      const r = JSON.parse(linea) as {
        herramienta?: unknown;
        resultado?: { ok?: unknown; datos?: unknown };
      };
      if (typeof r.herramienta === 'string') {
        salida.push({
          herramienta: r.herramienta,
          ok: r.resultado?.ok === true,
          datos: r.resultado?.datos,
        });
      }
    } catch {
      // Una línea que no es un resultado: se ignora.
    }
  }
  return salida;
}

/** El contrato del inquilino a consultar: el ACTIVO o, si no hay, el primero de `mis_contratos`. */
function contratoDeMisContratos(
  resultados: ReturnType<typeof resultadosDelTexto>,
): string | null {
  const lectura = resultados.find((r) => r.herramienta === 'mis_contratos');
  const datos = (lectura?.ok ? lectura.datos : null) as {
    contratos?: unknown;
  } | null;
  if (!Array.isArray(datos?.contratos)) return null;
  const validos = (datos.contratos as unknown[]).filter(
    (c): c is { contratoId: string; estado?: unknown } =>
      typeof c === 'object' &&
      c !== null &&
      typeof (c as { contratoId?: unknown }).contratoId === 'string' &&
      UUID.test((c as { contratoId: string }).contratoId),
  );
  const elegido = validos.find((c) => c.estado === 'ACTIVO') ?? validos[0];
  return elegido?.contratoId ?? null;
}

type IntencionInquilino = 'ESTADO' | 'RECIBOS' | 'CONTRATOS' | 'LEGAL' | null;

/** Qué quiere un INQUILINO, por palabras clave del mensaje (ya sin tildes ni mayúsculas). */
function intencionDelInquilino(normal: string): IntencionInquilino {
  if (
    /\b(debo|debe|adeud|deuda|saldo|mora|proximo pago|cuando pago|vence)/.test(
      normal,
    )
  ) {
    return 'ESTADO';
  }
  if (/\brecibo/.test(normal)) return 'RECIBOS';
  if (/\bcontrato/.test(normal)) return 'CONTRATOS';
  if (
    /\b(ley|legal|preaviso|deposito|subarr|reajuste|ipc|reparacion)/.test(
      normal,
    )
  ) {
    return 'LEGAL';
  }
  return null;
}

/**
 * Modo demo del asistente (tarea `asistente-paso`), determinista y sin red: elige herramienta por palabras
 * clave del mensaje actual (sin distinguir tildes ni mayúsculas) y, con resultados de herramientas, responde
 * copiando la primera cifra *_cop. Solo mira el mensaje actual, no el historial.
 *
 * Es sensible al rol, que se deduce de las herramientas que lista `instruccionSistema`: un INQUILINO (el que
 * tiene `mi_estado_de_cuenta`) nunca recibe una herramienta de arrendador. Como `mi_estado_de_cuenta` y
 * `mis_recibos` piden `contrato_id` y el mensaje no lo trae, primero se leen sus contratos
 * (`mis_contratos`) y con el resultado se pide la herramienta con el contrato ACTIVO.
 */
function pasoDemoAsistente(solicitud: SolicitudCanal): object {
  const texto = solicitud.texto ?? '';
  // Sin contratos no se le describe `mi_estado_de_cuenta`: el rol también está escrito.
  const esInquilino = /mi_estado_de_cuenta|Hablas con un INQUILINO/.test(
    solicitud.instruccionSistema ?? '',
  );
  const marcaResultados = /(?:^|\n)=== RESULTADOS_HERRAMIENTAS/.exec(texto);
  if (marcaResultados) {
    if (esInquilino) {
      const intencion = intencionDelInquilino(sinTildes(mensajeActual(texto)));
      if (intencion === 'ESTADO' || intencion === 'RECIBOS') {
        const resultados = resultadosDelTexto(texto, marcaResultados.index);
        const destino =
          intencion === 'ESTADO' ? 'mi_estado_de_cuenta' : 'mis_recibos';
        if (!resultados.some((r) => r.herramienta === destino)) {
          const contratoId = contratoDeMisContratos(resultados);
          if (contratoId) {
            return {
              tipo: 'USAR_HERRAMIENTA',
              herramienta: destino,
              parametros: { contrato_id: contratoId },
            };
          }
          return {
            tipo: 'RESPONDER',
            texto: 'No encontré contratos vinculados a tu cuenta.',
          };
        }
      }
    }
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
  if (esInquilino) {
    // Para el inquilino nunca se piden herramientas de arrendador (resumen_panel, pagos_por_validar…).
    switch (intencionDelInquilino(normal)) {
      case 'ESTADO':
      case 'RECIBOS':
      case 'CONTRATOS':
        return usa('mis_contratos');
      case 'LEGAL':
        return usa('consultar_base_legal', { consulta: mensaje });
      default:
        return {
          tipo: 'RESPONDER',
          texto:
            'Hola, puedo ayudarte con tus contratos, pagos y dudas sobre arriendos. ¿Qué necesitas?',
        };
    }
  }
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
