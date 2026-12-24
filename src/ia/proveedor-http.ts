import { ErrorProveedorIa } from './canal-ia.interface';

export interface RespuestaHttp {
  /** Cuerpo JSON de una respuesta 2xx. Nunca se lee el de una respuesta de error. */
  cuerpo: unknown;
  cabeceras: Headers;
}

/** Retry-After en segundos → milisegundos; undefined si falta o no es un número. */
export function esperaDeRetryAfter(valor: string | null): number | undefined {
  if (valor === null || valor.trim() === '') return undefined;
  const segundos = Number(valor);
  if (!Number.isFinite(segundos) || segundos < 0) return undefined;
  return Math.round(segundos * 1000);
}

/**
 * POST con tiempo máximo (temporizador + AbortController: respeta temporizadores falsos) y errores
 * tipados. El cuerpo de una respuesta de error NO se lee ni se repite: puede traer datos del proveedor
 * y nunca debe llegar a logs ni a mensajes. Los mensajes de error son genéricos.
 */
export async function postJsonConTiempo(
  fetchImpl: typeof fetch,
  url: string,
  init: { headers: Record<string, string>; body: string },
  tiempoMaximoMs: number,
): Promise<RespuestaHttp> {
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), tiempoMaximoMs);
  try {
    const respuesta = await fetchImpl(url, {
      method: 'POST',
      headers: init.headers,
      body: init.body,
      signal: controlador.signal,
    });
    if (respuesta.status === 429) {
      throw new ErrorProveedorIa(
        'CUOTA',
        'El proveedor de IA limitó las peticiones.',
        esperaDeRetryAfter(respuesta.headers.get('retry-after')),
      );
    }
    if (respuesta.status >= 500) {
      throw new ErrorProveedorIa('SERVIDOR', 'El proveedor de IA falló.');
    }
    if (respuesta.status < 200 || respuesta.status >= 300) {
      throw new ErrorProveedorIa(
        'RECHAZADA',
        'El proveedor de IA rechazó la solicitud.',
      );
    }
    try {
      return {
        cuerpo: (await respuesta.json()) as unknown,
        cabeceras: respuesta.headers,
      };
    } catch (error) {
      if (controlador.signal.aborted) throw error;
      throw new ErrorProveedorIa(
        'RESPUESTA_INVALIDA',
        'El proveedor de IA devolvió una respuesta ilegible.',
      );
    }
  } catch (error) {
    if (error instanceof ErrorProveedorIa) throw error;
    if (controlador.signal.aborted) {
      throw new ErrorProveedorIa(
        'TIEMPO',
        'El proveedor de IA no respondió a tiempo.',
      );
    }
    throw new ErrorProveedorIa(
      'SERVIDOR',
      'No se pudo contactar al proveedor de IA.',
    );
  } finally {
    clearTimeout(temporizador);
  }
}

/** Lee un entero de uso de tokens si es un número válido. */
export function enteroOpcional(valor: unknown): number | undefined {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 0
    ? valor
    : undefined;
}
