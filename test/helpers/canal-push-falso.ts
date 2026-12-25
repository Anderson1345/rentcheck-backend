import {
  CanalPush,
  MensajePush,
  ReciboPush,
  ResultadoEnvio,
} from '../../src/push/canal-push.interface';

/** Canal de avisos de prueba: guarda lo enviado y responde lo que se le pida, sin salir a la red. */
export class CanalPushFalso implements CanalPush {
  enviados: MensajePush[] = [];
  grupos: number[] = [];
  activo = true;
  /** Si está, decide qué pasa con cada grupo antes de aceptarlo. */
  alEnviar?: (mensajes: MensajePush[]) => Promise<ResultadoEnvio[]> | void;
  respuestas = new Map<string, ReciboPush>();

  disponible() {
    return this.activo;
  }

  async enviar(mensajes: MensajePush[]): Promise<ResultadoEnvio[]> {
    this.grupos.push(mensajes.length);
    const otra = this.alEnviar?.(mensajes);
    if (otra) return otra;
    this.enviados.push(...mensajes);
    return Promise.resolve(
      mensajes.map(({ para, alerta_id }) => ({
        ok: true as const,
        ticket: `${alerta_id}:${para}`,
      })),
    );
  }

  recibos(tickets: string[]) {
    return Promise.resolve(
      new Map([...this.respuestas].filter(([t]) => tickets.includes(t))),
    );
  }

  olvidar() {
    this.enviados = [];
    this.grupos = [];
    this.alEnviar = undefined;
    this.respuestas.clear();
    this.activo = true;
  }
}
