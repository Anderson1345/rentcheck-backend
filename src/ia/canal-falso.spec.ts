import { DEFINICIONES_HERRAMIENTAS } from '../asistente/herramientas/herramientas.registro';
import type { RolAsistente } from '../asistente/herramientas/herramientas.tipos';
import {
  construirInstruccionSistema,
  construirTextoPaso,
  type ResultadoParaModelo,
} from '../asistente/prompt-asistente';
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

describe('CanalIaFalso: tarea asistente-paso (modo demo sin cuenta)', () => {
  const instruccion = (rol: RolAsistente) =>
    construirInstruccionSistema(
      rol,
      DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)),
    );

  async function pedir(
    mensaje: string,
    opciones: {
      rol?: RolAsistente;
      resultados?: ResultadoParaModelo[];
      historial?: { autor: 'USUARIO' | 'ASISTENTE'; texto: string }[];
    } = {},
  ): Promise<Record<string, unknown>> {
    const rol = opciones.rol ?? 'ARRENDADOR';
    const r = await new CanalIaFalso().llamar({
      tarea: 'asistente-paso',
      modelo: 'modelo-falso',
      instruccionSistema: instruccion(rol),
      texto: construirTextoPaso({
        historial: opciones.historial ?? [],
        mensaje,
        resultados: opciones.resultados ?? [],
      }),
      tiempoMaximoMs: 1000,
    });
    return JSON.parse(r.texto) as Record<string, unknown>;
  }

  it.each([
    '¿Quién está en mora?',
    'quien me debe plata',
    'Dime los DEUDORES',
    'cuáles son los morosos',
  ])('"%s" → usa resumen_panel', async (mensaje) => {
    expect(await pedir(mensaje)).toEqual({
      tipo: 'USAR_HERRAMIENTA',
      herramienta: 'resumen_panel',
      parametros: {},
    });
  });

  it.each([
    '¿Qué pagos hay?',
    'tengo algo por VALIDAR',
    'revisar un comprobante',
  ])('"%s" → usa pagos_por_validar', async (mensaje) => {
    expect(await pedir(mensaje)).toMatchObject({
      tipo: 'USAR_HERRAMIENTA',
      herramienta: 'pagos_por_validar',
    });
  });

  it('"contrato" → listar_contratos si la instrucción lo lista; mis_contratos si no', async () => {
    expect(
      await pedir('muéstrame mis contratos', { rol: 'ARRENDADOR' }),
    ).toMatchObject({
      herramienta: 'listar_contratos',
    });
    expect(
      await pedir('muéstrame mi contrato', { rol: 'INQUILINO' }),
    ).toMatchObject({
      herramienta: 'mis_contratos',
    });
  });

  it.each([
    '¿Cuánto es el preaviso?',
    'sobre el depósito',
    'y el deposito?',
    'qué dice la ley',
    'explícame el reajuste',
    'cuánto sube el IPC',
    'quién paga una reparación',
    '¿puedo subarrendar?',
    'es legal esto',
  ])(
    '"%s" → consultar_base_legal con el mensaje como consulta',
    async (mensaje) => {
      expect(await pedir(mensaje)).toEqual({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'consultar_base_legal',
        parametros: { consulta: mensaje },
      });
    },
  );

  it('sin tildes ni mayúsculas importantes: "MORA", "mora" y "móra" dan lo mismo', async () => {
    const a = await pedir('MORA');
    const b = await pedir('mora');
    const c = await pedir('móra');
    expect(a).toEqual(b);
    expect(b).toEqual(c);
  });

  it('solo mira el mensaje actual, no el historial', async () => {
    const r = await pedir('hola', {
      historial: [{ autor: 'USUARIO', texto: '¿quién está en mora?' }],
    });
    expect(r.tipo).toBe('RESPONDER');
  });

  it('con RESULTADOS_HERRAMIENTAS responde copiando la primera cifra *_cop', async () => {
    const r = await pedir('¿quién me debe?', {
      resultados: [
        {
          herramienta: 'resumen_panel',
          resultado: {
            ok: true,
            datos: { saldo_cop: '$1.500.000', otro: { total_cop: '$9.000' } },
          },
        },
      ],
    });
    expect(r.tipo).toBe('RESPONDER');
    expect(String(r.texto)).toContain('$1.500.000');
    expect(String(r.texto)).not.toContain('$9.000');
  });

  it('con resultados sin cifras responde "Listo, revisé la información."', async () => {
    const r = await pedir('contratos', {
      resultados: [
        {
          herramienta: 'listar_contratos',
          resultado: { ok: true, datos: { n: 2 } },
        },
      ],
    });
    expect(r).toEqual({
      tipo: 'RESPONDER',
      texto: 'Listo, revisé la información.',
    });
  });

  it('si nada coincide responde con una ayuda corta', async () => {
    const r = await pedir('buenos días');
    expect(r.tipo).toBe('RESPONDER');
    expect(String(r.texto).length).toBeGreaterThan(10);
    expect(String(r.texto).length).toBeLessThan(300);
    expect(String(r.texto)).not.toMatch(/\$/);
  });

  it('es determinista, no usa red y guarda la solicitud', async () => {
    const canal = new CanalIaFalso();
    const solicitud = {
      tarea: 'asistente-paso',
      modelo: 'modelo-falso',
      instruccionSistema: instruccion('ARRENDADOR'),
      texto: construirTextoPaso({
        historial: [],
        mensaje: 'mora',
        resultados: [],
      }),
      tiempoMaximoMs: 1000,
    };
    const a = await canal.llamar(solicitud);
    const b = await canal.llamar(solicitud);
    expect(a).toEqual(b);
    expect(canal.llamadas).toHaveLength(2);
  });

  it('una configuración explícita de la tarea tiene prioridad sobre el comportamiento demo', async () => {
    const canal = new CanalIaFalso();
    canal.configurar('asistente-paso', {
      tipo: 'RESPONDER',
      texto: 'configurado',
    });
    const r = await canal.llamar({
      tarea: 'asistente-paso',
      modelo: 'm',
      instruccionSistema: instruccion('ARRENDADOR'),
      texto: construirTextoPaso({
        historial: [],
        mensaje: 'mora',
        resultados: [],
      }),
      tiempoMaximoMs: 1000,
    });
    expect(JSON.parse(r.texto)).toEqual({
      tipo: 'RESPONDER',
      texto: 'configurado',
    });
  });
});
