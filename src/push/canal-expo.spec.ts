import { CanalExpo } from './canal-expo';
import { FalloPush, type MensajePush } from './canal-push.interface';

const mensaje = (para: string): MensajePush => ({
  para,
  titulo: 'Pago aprobado',
  cuerpo: 'Tu pago fue aprobado.',
  alerta_id: `alerta-${para}`,
});

describe('CanalExpo (sin salir a la red)', () => {
  let pedir: jest.SpyInstance;
  beforeEach(() => {
    pedir = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => pedir.mockRestore());

  const responde = (cuerpo: unknown, status = 200) =>
    pedir.mockResolvedValue(new Response(JSON.stringify(cuerpo), { status }));

  it('manda el grupo y lee cada respuesta en orden', async () => {
    responde({
      data: [
        { status: 'ok', id: 't1' },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'MessageRateExceeded' } },
        { status: 'error', message: 'otra cosa' },
      ],
    });
    const canal = new CanalExpo('secreto');
    expect(await canal.enviar(['a', 'b', 'c', 'd'].map(mensaje))).toEqual([
      { ok: true, ticket: 't1' },
      { ok: false, error: 'SIN_DISPOSITIVO' },
      { ok: false, error: 'DEMASIADOS' },
      { ok: false, error: 'RECHAZADO' },
    ]);
    const [url, opciones] = pedir.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer secreto' });
    const enviado = JSON.parse(opciones.body as string) as object[];
    expect(enviado[0]).toEqual({
      to: 'a',
      title: 'Pago aprobado',
      body: 'Tu pago fue aprobado.',
      data: { alerta_id: 'alerta-a' },
      sound: 'default',
    });
  });

  it('sin token no manda el encabezado', async () => {
    responde({ data: [{ status: 'ok', id: 't1' }] });
    await new CanalExpo().enviar([mensaje('a')]);
    const [, opciones] = pedir.mock.calls[0] as [string, RequestInit];
    expect(opciones.headers).not.toHaveProperty('Authorization');
  });

  it('lee los recibos que ya hay', async () => {
    responde({
      data: {
        t1: { status: 'ok' },
        t2: { status: 'error', details: { error: 'DeviceNotRegistered' } },
      },
    });
    const recibos = await new CanalExpo().recibos(['t1', 't2', 't3']);
    expect([...recibos]).toEqual([
      ['t1', { ok: true }],
      ['t2', { ok: false, error: 'SIN_DISPOSITIVO' }],
    ]);
  });

  it.each([
    [429, true],
    [503, true],
    [504, false],
    [400, false],
  ])(
    'HTTP %i: repetible = %s, y el error no lleva el código del celular',
    async (status, reintentable) => {
      responde({ errors: [{ message: 'token-secreto' }] }, status);
      const error: unknown = await new CanalExpo()
        .enviar([mensaje('token-secreto')])
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(FalloPush);
      expect((error as FalloPush).reintentable).toBe(reintentable);
      expect((error as FalloPush).message).not.toContain('token-secreto');
    },
  );

  it('un corte o una respuesta que no se entiende no se repiten: pudo haber llegado', async () => {
    pedir.mockRejectedValueOnce(new Error('timeout token-secreto'));
    responde({ data: [] });
    for (let i = 0; i < 2; i += 1) {
      const error: unknown = await new CanalExpo()
        .enviar([mensaje('a')])
        .catch((e: unknown) => e);
      expect((error as FalloPush).reintentable).toBe(false);
      expect((error as FalloPush).message).not.toContain('token-secreto');
    }
  });
});
