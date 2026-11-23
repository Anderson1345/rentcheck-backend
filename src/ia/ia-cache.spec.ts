import { CacheIa, huellaDeSolicitud } from './ia-cache';

const base = {
  tarea: 'leer-comprobante',
  proveedor: 'groq',
  modelo: 'qwen/qwen3.8-27b',
  instruccionSistema: 'Extrae.',
  texto: 'hola',
  imagen: { datos: Buffer.from([1, 2, 3]), tipoMime: 'image/png' },
};

describe('huellaDeSolicitud', () => {
  it('es un SHA-256 en hexadecimal y es estable para la misma entrada', () => {
    const a = huellaDeSolicitud(base);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDeSolicitud({ ...base, imagen: { ...base.imagen } })).toBe(a);
  });

  it('cambia con la tarea, el proveedor, el modelo y cada parte de la entrada', () => {
    const a = huellaDeSolicitud(base);
    const variantes = [
      { ...base, tarea: 'otra' },
      { ...base, proveedor: 'gemini' },
      { ...base, modelo: 'otro' },
      { ...base, instruccionSistema: 'Otra instrucción.' },
      { ...base, texto: 'hola!' },
      { ...base, texto: undefined },
      { ...base, imagen: { ...base.imagen, tipoMime: 'image/jpeg' } },
      { ...base, imagen: { ...base.imagen, datos: Buffer.from([1, 2, 4]) } },
      { ...base, imagen: undefined },
    ];
    const huellas = new Set([a, ...variantes.map((v) => huellaDeSolicitud(v))]);
    expect(huellas.size).toBe(variantes.length + 1);
  });

  it('no confunde campos contiguos (texto "ab"+"c" frente a "a"+"bc")', () => {
    expect(
      huellaDeSolicitud({ ...base, instruccionSistema: 'ab', texto: 'c' }),
    ).not.toBe(
      huellaDeSolicitud({ ...base, instruccionSistema: 'a', texto: 'bc' }),
    );
  });
});

describe('CacheIa', () => {
  const T0 = 1_000_000;
  const DIA_MS = 24 * 60 * 60 * 1000;

  it('devuelve lo guardado y undefined si no existe', () => {
    const cache = new CacheIa();
    expect(cache.obtener('a', T0)).toBeUndefined();
    cache.guardar('a', { x: 1 }, T0);
    expect(cache.obtener('a', T0 + 1)).toEqual({ x: 1 });
  });

  it('vence a las 24 horas exactas', () => {
    const cache = new CacheIa();
    cache.guardar('a', { x: 1 }, T0);
    expect(cache.obtener('a', T0 + DIA_MS - 1)).toEqual({ x: 1 });
    expect(cache.obtener('a', T0 + DIA_MS)).toBeUndefined();
    // Y lo vencido se retira.
    expect(cache.tamano()).toBe(0);
  });

  it('guarda como máximo 200 entradas: al pasar, sale la más antigua', () => {
    const cache = new CacheIa();
    for (let i = 0; i < 201; i++) cache.guardar(`k${i}`, { i }, T0 + i);
    expect(cache.tamano()).toBe(200);
    expect(cache.obtener('k0', T0 + 300)).toBeUndefined();
    expect(cache.obtener('k1', T0 + 300)).toEqual({ i: 1 });
    expect(cache.obtener('k200', T0 + 300)).toEqual({ i: 200 });
  });

  it('volver a guardar la misma clave no ocupa un lugar más', () => {
    const cache = new CacheIa();
    for (let i = 0; i < 200; i++) cache.guardar(`k${i}`, { i }, T0);
    cache.guardar('k5', { nuevo: true }, T0 + 1);
    expect(cache.tamano()).toBe(200);
    expect(cache.obtener('k0', T0 + 2)).toEqual({ i: 0 });
    expect(cache.obtener('k5', T0 + 2)).toEqual({ nuevo: true });
  });

  it('entrega copias: cambiar lo devuelto no altera lo guardado', () => {
    const cache = new CacheIa();
    cache.guardar('a', { lista: [1] }, T0);
    const primera = cache.obtener('a', T0) as { lista: number[] };
    primera.lista.push(2);
    expect(cache.obtener('a', T0)).toEqual({ lista: [1] });
  });
});
