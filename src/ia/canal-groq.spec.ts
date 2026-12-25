import { CanalGroq } from './canal-groq';
import { ErrorProveedorIa, SolicitudCanal } from './canal-ia.interface';

const CLAVE = 'gsk_clave_secreta_de_prueba';

interface RespuestaSimulada {
  status: number;
  ok: boolean;
  headers: Headers;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

function respuesta(
  status: number,
  cuerpo: unknown,
  cabeceras: Record<string, string> = {},
): RespuestaSimulada {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(cabeceras),
    json: () => Promise.resolve(cuerpo),
    text: () => Promise.resolve(JSON.stringify(cuerpo)),
  };
}

const exito = (contenido: string) =>
  respuesta(200, {
    choices: [{ message: { content: contenido } }],
    usage: { prompt_tokens: 11, completion_tokens: 7 },
  });

const solicitud = (extra: Partial<SolicitudCanal> = {}): SolicitudCanal => ({
  tarea: 'prueba',
  modelo: 'qwen/qwen3.8-27b',
  instruccionSistema: 'Extrae los datos.',
  texto: 'monto 1000',
  tiempoMaximoMs: 10000,
  ...extra,
});

type Fetch = jest.Mock<Promise<RespuestaSimulada>, [string, RequestInit]>;
const nuevoFetch = (): Fetch =>
  jest.fn<Promise<RespuestaSimulada>, [string, RequestInit]>();
const crear = (fetchSimulado: Fetch) =>
  new CanalGroq(CLAVE, fetchSimulado as unknown as typeof fetch);

function cuerpoEnviado(f: Fetch): Record<string, unknown> {
  return JSON.parse(f.mock.calls[0][1].body as string) as Record<
    string,
    unknown
  >;
}

describe('CanalGroq', () => {
  afterEach(() => jest.useRealTimers());

  it('llama al endpoint compatible con OpenAI con la clave en la cabecera Authorization', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{"a":1}'));
    await crear(f).llamar(solicitud());
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(init.method).toBe('POST');
    const cabeceras = init.headers as Record<string, string>;
    expect(cabeceras.Authorization).toBe(`Bearer ${CLAVE}`);
    expect(cabeceras['Content-Type']).toBe('application/json');
    expect(url).not.toContain(CLAVE);
  });

  it('solo texto: mensaje de sistema que pide JSON, mensaje de usuario como texto y modo JSON', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{"a":1}'));
    await crear(f).llamar(solicitud());
    const cuerpo = cuerpoEnviado(f);
    expect(cuerpo.model).toBe('qwen/qwen3.8-27b');
    expect(cuerpo.response_format).toEqual({ type: 'json_object' });
    expect(cuerpo.temperature).toBe(0);
    expect(cuerpo.stream).not.toBe(true);
    const mensajes = cuerpo.messages as { role: string; content: unknown }[];
    expect(mensajes[0].role).toBe('system');
    expect(String(mensajes[0].content)).toContain('Extrae los datos.');
    expect(String(mensajes[0].content)).toMatch(/JSON/);
    expect(mensajes[1]).toEqual({ role: 'user', content: 'monto 1000' });
  });

  it('con imagen: contenido de usuario con texto e image_url como data URL en base64', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{"a":1}'));
    const datos = Buffer.from([1, 2, 3, 250]);
    await crear(f).llamar(
      solicitud({ imagen: { datos, tipoMime: 'image/png' } }),
    );
    const mensajes = cuerpoEnviado(f).messages as {
      role: string;
      content: unknown;
    }[];
    expect(mensajes[1].content).toEqual([
      { type: 'text', text: 'monto 1000' },
      {
        type: 'image_url',
        image_url: { url: `data:image/png;base64,${datos.toString('base64')}` },
      },
    ]);
  });

  it('solo imagen (sin texto): el contenido lleva únicamente la imagen', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{}'));
    await crear(f).llamar(
      solicitud({
        texto: undefined,
        imagen: { datos: Buffer.from('x'), tipoMime: 'image/jpeg' },
      }),
    );
    const mensajes = cuerpoEnviado(f).messages as { content: unknown[] }[];
    expect(mensajes[1].content).toHaveLength(1);
  });

  it('con un modelo Qwen apaga el razonamiento visible para que el contenido sea JSON limpio', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{}'));
    await crear(f).llamar(solicitud());
    const cuerpo = cuerpoEnviado(f);
    expect(cuerpo.reasoning_format).toBe('hidden');
    expect(cuerpo.reasoning_effort).toBe('none');
  });

  it('con otro modelo no envía parámetros de razonamiento (podrían dar 400)', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{}'));
    await crear(f).llamar(solicitud({ modelo: 'otro/modelo' }));
    const cuerpo = cuerpoEnviado(f);
    expect(cuerpo).not.toHaveProperty('reasoning_format');
    expect(cuerpo).not.toHaveProperty('reasoning_effort');
  });

  it('devuelve el texto y los tokens de uso', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{"a":1}'));
    await expect(crear(f).llamar(solicitud())).resolves.toEqual({
      texto: '{"a":1}',
      tokensEntrada: 11,
      tokensSalida: 7,
    });
  });

  it('sin usage, los tokens quedan sin definir', async () => {
    const f = nuevoFetch().mockResolvedValue(
      respuesta(200, { choices: [{ message: { content: '{}' } }] }),
    );
    const r = await crear(f).llamar(solicitud());
    expect(r.tokensEntrada).toBeUndefined();
    expect(r.tokensSalida).toBeUndefined();
  });

  async function fallo(f: Fetch): Promise<ErrorProveedorIa> {
    try {
      await crear(f).llamar(solicitud());
    } catch (error) {
      return error as ErrorProveedorIa;
    }
    throw new Error('debía fallar');
  }

  it('429 con Retry-After en segundos: tipo CUOTA con la espera en ms', async () => {
    const f = nuevoFetch().mockResolvedValue(
      respuesta(429, { error: 'x' }, { 'retry-after': '2' }),
    );
    const e = await fallo(f);
    expect(e).toBeInstanceOf(ErrorProveedorIa);
    expect(e.tipo).toBe('CUOTA');
    expect(e.retryAfterMs).toBe(2000);
  });

  it('429 sin Retry-After (o con un valor que no es número): CUOTA sin espera conocida', async () => {
    const variantes: Record<string, string>[] = [
      {},
      { 'retry-after': 'pronto' },
    ];
    for (const cabeceras of variantes) {
      const f = nuevoFetch().mockResolvedValue(respuesta(429, {}, cabeceras));
      const e = await fallo(f);
      expect(e.tipo).toBe('CUOTA');
      expect(e.retryAfterMs).toBeUndefined();
    }
  });

  it('5xx: tipo SERVIDOR', async () => {
    for (const status of [500, 502, 503]) {
      const f = nuevoFetch().mockResolvedValue(respuesta(status, {}));
      expect((await fallo(f)).tipo).toBe('SERVIDOR');
    }
  });

  it('otros 4xx (clave mala, solicitud inválida): tipo RECHAZADA', async () => {
    for (const status of [400, 401, 403, 404]) {
      const f = nuevoFetch().mockResolvedValue(respuesta(status, {}));
      expect((await fallo(f)).tipo).toBe('RECHAZADA');
    }
  });

  it('error de red: tipo SERVIDOR y el mensaje no repite la clave ni el texto del error original', async () => {
    const f = nuevoFetch().mockRejectedValue(
      new Error(`fallo de red con ${CLAVE}`),
    );
    const e = await fallo(f);
    expect(e.tipo).toBe('SERVIDOR');
    expect(e.message).not.toContain(CLAVE);
  });

  it('respuesta que no es JSON o sin contenido: tipo RESPUESTA_INVALIDA', async () => {
    const sinJson: RespuestaSimulada = {
      ...respuesta(200, {}),
      json: () => Promise.reject(new Error('no es json')),
    };
    expect((await fallo(nuevoFetch().mockResolvedValue(sinJson))).tipo).toBe(
      'RESPUESTA_INVALIDA',
    );
    for (const cuerpo of [
      {},
      { choices: [] },
      { choices: [{ message: {} }] },
    ]) {
      const f = nuevoFetch().mockResolvedValue(respuesta(200, cuerpo));
      expect((await fallo(f)).tipo).toBe('RESPUESTA_INVALIDA');
    }
  });

  it('tiempo máximo: aborta la petición y falla con tipo TIEMPO', async () => {
    jest.useFakeTimers();
    const f: Fetch = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise<RespuestaSimulada>((_resolver, rechazar) => {
          init.signal?.addEventListener('abort', () => {
            rechazar(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    const promesa = crear(f)
      .llamar(solicitud({ tiempoMaximoMs: 4000 }))
      .catch((e: unknown) => e as ErrorProveedorIa);
    await jest.advanceTimersByTimeAsync(3999);
    let resuelta = false;
    void promesa.then(() => {
      resuelta = true;
    });
    await Promise.resolve();
    expect(resuelta).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    const e = (await promesa) as ErrorProveedorIa;
    expect(e).toBeInstanceOf(ErrorProveedorIa);
    expect(e.tipo).toBe('TIEMPO');
  });

  it('entrega el límite que informan las cabeceras, o nada si no vienen (BK1 F8)', async () => {
    const conLimite = respuesta(
      200,
      { choices: [{ message: { content: '{}' } }] },
      {
        'x-ratelimit-limit-tokens': '6000',
        'x-ratelimit-remaining-tokens': '3500',
        'x-ratelimit-reset-tokens': '25s',
      },
    );
    const f = nuevoFetch()
      .mockResolvedValueOnce(conLimite)
      .mockResolvedValueOnce(exito('{}'));
    const canal = crear(f);
    expect((await canal.llamar(solicitud())).limite).toEqual({
      tokens: { maximo: 6000, quedan: 3500, reinicioMs: 25_000 },
    });
    expect((await canal.llamar(solicitud())).limite).toBeUndefined();
  });
});
