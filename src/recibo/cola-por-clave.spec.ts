import { ColaPorClave } from './cola-por-clave';

function pendiente<T = void>() {
  let resolver!: (valor: T) => void;
  let rechazar!: (error: unknown) => void;
  const promesa = new Promise<T>((res, rej) => {
    resolver = res;
    rechazar = rej;
  });
  return { promesa, resolver, rechazar };
}

describe('ColaPorClave', () => {
  it('las tareas de la misma clave corren de a una, en orden de llegada', async () => {
    const cola = new ColaPorClave();
    const eventos: string[] = [];
    const a = pendiente();
    const primera = cola.ejecutar('arr-1', async () => {
      eventos.push('a:inicio');
      await a.promesa;
      eventos.push('a:fin');
      return 'a';
    });
    const segunda = cola.ejecutar('arr-1', () => {
      eventos.push('b:inicio');
      return Promise.resolve('b');
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(eventos).toEqual(['a:inicio']);
    a.resolver();
    expect(await primera).toBe('a');
    expect(await segunda).toBe('b');
    expect(eventos).toEqual(['a:inicio', 'a:fin', 'b:inicio']);
  });

  it('claves distintas no se esperan entre sí', async () => {
    const cola = new ColaPorClave();
    const lenta = pendiente();
    const eventos: string[] = [];
    const deUno = cola.ejecutar('uno', async () => {
      await lenta.promesa;
      eventos.push('uno');
    });
    await cola.ejecutar('dos', () => {
      eventos.push('dos');
      return Promise.resolve();
    });
    expect(eventos).toEqual(['dos']);
    lenta.resolver();
    await deUno;
    expect(eventos).toEqual(['dos', 'uno']);
  });

  it('una tarea que falla no detiene a la siguiente y su error llega a quien la pidió', async () => {
    const cola = new ColaPorClave();
    const falla = cola.ejecutar('k', () => Promise.reject(new Error('boom')));
    const sigue = cola.ejecutar('k', () => Promise.resolve('ok'));
    await expect(falla).rejects.toThrow('boom');
    await expect(sigue).resolves.toBe('ok');
  });

  it('no deja claves colgadas cuando termina todo', async () => {
    const cola = new ColaPorClave();
    await Promise.all([
      cola.ejecutar('a', () => Promise.resolve(1)),
      cola.ejecutar('b', () => Promise.reject(new Error('x')).catch(() => 2)),
    ]);
    await new Promise((r) => setTimeout(r, 10));
    expect(cola.claves).toBe(0);
  });
});
