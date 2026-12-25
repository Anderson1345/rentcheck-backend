import {
  type CanalPush,
  type ErrorDeMensaje,
  FalloPush,
  type MensajePush,
  type ReciboPush,
  type ResultadoEnvio,
} from './canal-push.interface';

const URL_EXPO = 'https://exp.host/--/api/v2/push';
const TIEMPO_MAXIMO_MS = 10_000;
/** Con estos es seguro que Expo no aceptó el grupo. Un 504 o un corte no lo dicen: repetir podría duplicar. */
const SE_PUEDE_REPETIR = new Set([429, 500, 502, 503]);

interface RespuestaDeExpo {
  status?: string;
  id?: string;
  details?: { error?: string };
}

function errorDe({ details }: RespuestaDeExpo): ErrorDeMensaje {
  switch (details?.error) {
    case 'DeviceNotRegistered':
      return 'SIN_DISPOSITIVO';
    case 'MessageRateExceeded':
      return 'DEMASIADOS';
    default:
      return 'RECHAZADO';
  }
}

/** Servicio de avisos de Expo por HTTP. Los errores nunca llevan códigos de dispositivo ni la respuesta. */
export class CanalExpo implements CanalPush {
  constructor(private readonly token?: string) {}

  disponible() {
    return true;
  }

  async enviar(mensajes: MensajePush[]): Promise<ResultadoEnvio[]> {
    const data = await this.pedir(
      'send',
      mensajes.map(({ para, titulo, cuerpo, alerta_id }) => ({
        to: para,
        title: titulo,
        body: cuerpo,
        data: { alerta_id },
        sound: 'default',
      })),
    );
    if (!Array.isArray(data) || data.length !== mensajes.length) {
      throw new FalloPush('Expo respondió algo que no se entiende.', false);
    }
    return (data as RespuestaDeExpo[]).map((r) =>
      r.status === 'ok' && r.id
        ? { ok: true, ticket: r.id }
        : { ok: false, error: errorDe(r) },
    );
  }

  async recibos(tickets: string[]): Promise<Map<string, ReciboPush>> {
    const data = await this.pedir('getReceipts', { ids: tickets });
    return new Map(
      Object.entries((data ?? {}) as Record<string, RespuestaDeExpo>).map(
        ([ticket, r]) => [
          ticket,
          r.status === 'ok' ? { ok: true } : { ok: false, error: errorDe(r) },
        ],
      ),
    );
  }

  private async pedir(ruta: string, cuerpo: object): Promise<unknown> {
    let respuesta: Response;
    try {
      respuesta = await fetch(`${URL_EXPO}/${ruta}`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      });
    } catch {
      throw new FalloPush('No hubo respuesta de Expo.', false);
    }
    if (!respuesta.ok) {
      throw new FalloPush(
        `Expo rechazó la petición (HTTP ${respuesta.status}).`,
        SE_PUEDE_REPETIR.has(respuesta.status),
      );
    }
    try {
      return ((await respuesta.json()) as { data?: unknown }).data;
    } catch {
      throw new FalloPush('Expo respondió algo que no se entiende.', false);
    }
  }
}
