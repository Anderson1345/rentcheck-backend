import type {
  CanalPush,
  MensajePush,
  ReciboPush,
  ResultadoEnvio,
} from './canal-push.interface';
import { CanalExpo } from './canal-expo';
import type { ConfiguracionPush } from './push.config';

/** Apagado: ni siquiera se busca qué mandar. */
export class CanalDesactivado implements CanalPush {
  disponible() {
    return false;
  }

  enviar(): Promise<ResultadoEnvio[]> {
    return Promise.resolve([]);
  }

  recibos(): Promise<Map<string, ReciboPush>> {
    return Promise.resolve(new Map<string, ReciboPush>());
  }
}

/** Para desarrollo: acepta todo y no sale a la red. */
export class CanalFalso implements CanalPush {
  disponible() {
    return true;
  }

  enviar(mensajes: MensajePush[]): Promise<ResultadoEnvio[]> {
    return Promise.resolve(
      mensajes.map((_mensaje, i) => ({ ok: true, ticket: `falso-${i}` })),
    );
  }

  recibos(tickets: string[]): Promise<Map<string, ReciboPush>> {
    return Promise.resolve(new Map(tickets.map((t) => [t, { ok: true }])));
  }
}

export function crearCanalPush({
  proveedor,
  tokenExpo,
}: ConfiguracionPush): CanalPush {
  switch (proveedor) {
    case 'expo':
      return new CanalExpo(tokenExpo);
    case 'falso':
      return new CanalFalso();
    default:
      return new CanalDesactivado();
  }
}
