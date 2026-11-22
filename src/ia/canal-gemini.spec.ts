import { CanalGemini } from './canal-gemini';
import { ErrorProveedorIa, SolicitudCanal } from './canal-ia.interface';

const CLAVE = 'AIza_clave_secreta_de_prueba';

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

const exito = (texto: string) =>
  respuesta(200, {
    candidates: [
      { content: { parts: [{ text: texto }] }, finishReason: 'STOP' },
    ],
    usageMetadata: { promptTokenCount: 21, candidatesTokenCount: 5 },
  });

const solicitud = (extra: Partial<SolicitudCanal> = {}): SolicitudCanal => ({
  tarea: 'prueba',
  modelo: 'gemini-modelo-de-prueba',
  instruccionSistema: 'Extrae los datos.',
  texto: 'monto 1000',
  tiempoMaximoMs: 10000,
  ...extra,
});

type Fetch = jest.Mock<Promise<RespuestaSimulada>, [string, RequestInit]>;
const nuevoFetch = (): Fetch =>
  jest.fn<Promise<RespuestaSimulada>, [string, RequestInit]>();
const crear = (fetchSimulado: Fetch) =>
  new CanalGemini(CLAVE, fetchSimulado as unknown as typeof fetch);

function cuerpoEnviado(f: Fetch): Record<string, unknown> {
  return JSON.parse(f.mock.calls[0][1].body as string) as Record<
    string,
    unknown
  >;
}

describe('CanalGemini', () => {
  afterEach(() => jest.useRealTimers());

  it('llama a generateContent del modelo con la clave en la cabecera x-goog-api-key (no en la URL)', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{"a":1}'));
    await crear(f).llamar(solicitud());
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-modelo-de-prueba:generateContent',
    );
    expect(url).not.toContain(CLAVE);
    expect(init.method).toBe('POST');
    const cabeceras = init.headers as Record<string, string>;
    expect(cabeceras['x-goog-api-key']).toBe(CLAVE);
    expect(cabeceras['Content-Type']).toBe('application/json');
  });

  it('el modelo se codifica en la ruta', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{}'));
    await crear(f).llamar(solicitud({ modelo: 'a/b c' }));
    expect(f.mock.calls[0][0]).toContain('/models/a%2Fb%20c:generateContent');
  });

  it('solo texto: instrucción de sistema, un turno de usuario y respuesta en JSON', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{"a":1}'));
    await crear(f).llamar(solicitud());
    const cuerpo = cuerpoEnviado(f);
    expect(JSON.stringify(cuerpo.systemInstruction)).toContain(
      'Extrae los datos.',
    );
    expect(cuerpo.contents).toEqual([
      { role: 'user', parts: [{ text: 'monto 1000' }] },
    ]);
    expect(cuerpo.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      temperature: 0,
    });
  });

  it('con imagen: parte inlineData con mimeType y data en base64', async () => {
    const f = nuevoFetch().mockResolvedValue(exito('{}'));
    const datos = Buffer.from([9, 8, 7, 255]);
    await crear(f).llamar(
      solicitud({ imagen: { datos, tipoMime: 'image/jpeg' } }),
    );
    expect(cuerpoEnviado(f).contents).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'monto 1000' },
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: datos.toString('base64'),
            },
          },
        ],
      },
    ]);
  });

  it('devuelve el texto (une las partes) y los tokens de uso', async () => {
    const f = nuevoFetch().mockResolvedValue(
      respuesta(200, {
        candidates: [
          { content: { parts: [{ text: '{"a"' }, { text: ':1}' }] } },
        ],
        usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 },
      }),
    );
    await expect(crear(f).llamar(solicitud())).resolves.toEqual({
      texto: '{"a":1}',
      tokensEntrada: 3,
      tokensSalida: 2,
    });
  });

  async function fallo(f: Fetch): Promise<ErrorProveedorIa> {
    try {
      await crear(f).llamar(solicitud());
    } catch (error) {
      return error as ErrorProveedorIa;
    }
    throw new Error('debía fallar');
  }

  it('429: tipo CUOTA, con Retry-After en segundos si viene', async () => {
    const con = nuevoFetch().mockResolvedValue(
      respuesta(429, {}, { 'retry-after': '3' }),
    );
    const a = await fallo(con);
    expect(a.tipo).toBe('CUOTA');
    expect(a.retryAfterMs).toBe(3000);
    const sin = nuevoFetch().mockResolvedValue(respuesta(429, {}));
    const b = await fallo(sin);
    expect(b.tipo).toBe('CUOTA');
    expect(b.retryAfterMs).toBeUndefined();
  });

  it('5xx es SERVIDOR; otros 4xx son RECHAZADA', async () => {
    for (const status of [500, 503]) {
      const f = nuevoFetch().mockResolvedValue(respuesta(status, {}));
      expect((await fallo(f)).tipo).toBe('SERVIDOR');
    }
    for (const status of [400, 401, 403]) {
      const f = nuevoFetch().mockResolvedValue(respuesta(status, {}));
      expect((await fallo(f)).tipo).toBe('RECHAZADA');
    }
  });

  it('error de red: SERVIDOR sin repetir la clave', async () => {
    const f = nuevoFetch().mockRejectedValue(new Error(`caída con ${CLAVE}`));
    const e = await fallo(f);
    expect(e.tipo).toBe('SERVIDOR');
    expect(e.message).not.toContain(CLAVE);
  });

  it('sin candidatos (bloqueo de seguridad) o sin texto: RESPUESTA_INVALIDA', async () => {
    for (const cuerpo of [
      {},
      { candidates: [] },
      { promptFeedback: { blockReason: 'SAFETY' } },
      { candidates: [{ content: { parts: [] } }] },
    ]) {
      const f = nuevoFetch().mockResolvedValue(respuesta(200, cuerpo));
      expect((await fallo(f)).tipo).toBe('RESPUESTA_INVALIDA');
    }
  });

  it('tiempo máximo: aborta y falla con tipo TIEMPO', async () => {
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
      .llamar(solicitud({ tiempoMaximoMs: 2500 }))
      .catch((e: unknown) => e as ErrorProveedorIa);
    await jest.advanceTimersByTimeAsync(2500);
    const e = (await promesa) as ErrorProveedorIa;
    expect(e).toBeInstanceOf(ErrorProveedorIa);
    expect(e.tipo).toBe('TIEMPO');
  });
});
