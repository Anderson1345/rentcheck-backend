import { Logger } from '@nestjs/common';
import type { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import {
  DireccionesFirmadas,
  DURACION_FIRMA_SEGUNDOS,
  MAXIMO_EN_MEMORIA,
  MEMORIA_MS,
} from './direcciones-firmadas';

describe('DireccionesFirmadas (BK3 H4)', () => {
  let vez: number;
  let firmar: jest.Mock<
    Promise<Map<string, string | null>>,
    [string[], number]
  >;
  let direcciones: DireccionesFirmadas;
  let avisos: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    vez = 0;
    firmar = jest.fn<ReturnType<typeof firmar>, [string[], number]>((rutas) => {
      vez += 1;
      return Promise.resolve(
        new Map<string, string | null>(
          rutas.map((ruta) => [ruta, `https://x/${ruta}?v=${vez}`]),
        ),
      );
    });
    direcciones = new DireccionesFirmadas({
      generarUrlsFirmadas: firmar,
    } as unknown as AlmacenamientoService);
    avisos = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const una = async (ruta: string) =>
    (await direcciones.firmar([ruta])).get(ruta);

  it('firma todo en una petición, sin repetir rutas, y la firma dura más que la memoria', async () => {
    const urls = await direcciones.firmar(['a', 'b', 'a']);
    expect(firmar.mock.calls).toEqual([[['a', 'b'], DURACION_FIRMA_SEGUNDOS]]);
    expect(urls.get('b')).toBe('https://x/b?v=1');
    expect([...urls.keys()]).toEqual(['a', 'b']);
    expect(DURACION_FIRMA_SEGUNDOS * 1000 - MEMORIA_MS).toBeGreaterThanOrEqual(
      10 * 60 * 1000,
    );
    expect(MEMORIA_MS).toBe(50 * 60 * 1000);
  });

  it('recuerda 50 minutos: solo pide lo que falta, y sin nada que pedir no llama', async () => {
    await una('a');
    jest.advanceTimersByTime(MEMORIA_MS - 1);
    expect(await una('a')).toBe('https://x/a?v=1');
    expect(firmar).toHaveBeenCalledTimes(1);
    await direcciones.firmar(['a', 'b']);
    expect(firmar).toHaveBeenLastCalledWith(['b'], DURACION_FIRMA_SEGUNDOS);
    jest.advanceTimersByTime(1);
    expect(await una('a')).toBe('https://x/a?v=3');
    await direcciones.firmar([]);
    expect(firmar).toHaveBeenCalledTimes(3);
  });

  it('nunca guarda más de 500: salen las más viejas, y una lista más larga se entrega completa', async () => {
    const memoria = (
      direcciones as unknown as { memoria: Map<string, unknown> }
    ).memoria;
    const rutas = Array.from({ length: 600 }, (_, i) => `r${i}`);
    const urls = await direcciones.firmar(rutas);
    expect(rutas.map((ruta) => urls.get(ruta) ?? null)).not.toContain(null);
    expect(memoria.size).toBe(MAXIMO_EN_MEMORIA);
    expect(MAXIMO_EN_MEMORIA).toBe(500);
    await una('nueva');
    expect(memoria.size).toBe(500);
    expect([...memoria.keys()].slice(0, 2)).toEqual(['r101', 'r102']);
  });

  it('un fallo no tumba nada, no se guarda y no deja la ruta en los registros', async () => {
    firmar.mockRejectedValueOnce(new Error('caído: inmuebles/secreta.jpg'));
    expect(await una('inmuebles/secreta.jpg')).toBeNull();
    firmar.mockResolvedValueOnce(
      new Map([
        ['a', 'https://x/a'],
        ['b', null],
      ]),
    );
    const urls = await direcciones.firmar(['a', 'b']);
    expect([urls.get('a'), urls.get('b')]).toEqual(['https://x/a', null]);
    expect(JSON.stringify(avisos.mock.calls)).not.toContain('secreta');
    expect(avisos).toHaveBeenCalledTimes(2);
    expect(await una('b')).toBe('https://x/b?v=1');
  });
});
