import { CanalIaFalso } from './canal-falso';
import { ErrorProveedorIa, SolicitudCanal } from './canal-ia.interface';

const solicitud = (extra: Partial<SolicitudCanal> = {}): SolicitudCanal => ({
  tarea: 'leer-comprobante',
  modelo: 'modelo-falso',
  instruccionSistema: 'x',
  texto: 'hola',
  tiempoMaximoMs: 1000,
  ...extra,
});

describe('CanalIaFalso', () => {
  it('es el proveedor "falso" y responde sin red una respuesta determinista', async () => {
    const canal = new CanalIaFalso();
    expect(canal.proveedor).toBe('falso');
    const a = await canal.llamar(solicitud());
    const b = await canal.llamar(solicitud());
    expect(a).toEqual(b);
    expect(() => void JSON.parse(a.texto)).not.toThrow();
  });

  it('se configura por tarea con un objeto, un texto o una función', async () => {
    const canal = new CanalIaFalso();
    canal.configurar('leer-comprobante', { monto: 5 });
    canal.configurar('texto-crudo', 'esto no es JSON');
    canal.configurar('dinamica', (s) => ({ eco: s.texto }));
    expect(JSON.parse((await canal.llamar(solicitud())).texto)).toEqual({
      monto: 5,
    });
    expect(
      (await canal.llamar(solicitud({ tarea: 'texto-crudo' }))).texto,
    ).toBe('esto no es JSON');
    expect(
      JSON.parse((await canal.llamar(solicitud({ tarea: 'dinamica' }))).texto),
    ).toEqual({ eco: 'hola' });
    // Otra tarea sin configurar sigue con la respuesta por defecto.
    expect(
      JSON.parse((await canal.llamar(solicitud({ tarea: 'otra' }))).texto),
    ).toEqual({});
  });

  it('una secuencia de respuestas se consume en orden (la última se repite)', async () => {
    const canal = new CanalIaFalso();
    canal.configurar('t', ['no json', { ok: true }]);
    const t = (s: Partial<SolicitudCanal> = {}) =>
      canal.llamar(solicitud({ tarea: 't', ...s }));
    expect((await t()).texto).toBe('no json');
    expect(JSON.parse((await t()).texto)).toEqual({ ok: true });
    expect(JSON.parse((await t()).texto)).toEqual({ ok: true });
  });

  it('puede simular una caída del proveedor y cuenta/guarda las llamadas', async () => {
    const canal = new CanalIaFalso();
    canal.fallar('t', new ErrorProveedorIa('SERVIDOR', 'caído'));
    await expect(canal.llamar(solicitud({ tarea: 't' }))).rejects.toMatchObject(
      {
        tipo: 'SERVIDOR',
      },
    );
    await canal.llamar(solicitud({ tarea: 'u' }));
    expect(canal.llamadas).toHaveLength(2);
    expect(canal.llamadas.map((l) => l.tarea)).toEqual(['t', 'u']);
  });

  it('reiniciar() limpia configuración y llamadas', async () => {
    const canal = new CanalIaFalso();
    canal.configurar('t', { a: 1 });
    await canal.llamar(solicitud({ tarea: 't' }));
    canal.reiniciar();
    expect(canal.llamadas).toHaveLength(0);
    expect(
      JSON.parse((await canal.llamar(solicitud({ tarea: 't' }))).texto),
    ).toEqual({});
  });
});
