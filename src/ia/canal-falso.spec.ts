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

describe('CanalIaFalso: tarea asistente-paso sensible al rol (RP08-A)', () => {
  const nombresDe = (rol: RolAsistente) =>
    DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)).map(
      (d) => d.nombre,
    );
  const instruccion = (rol: RolAsistente) =>
    construirInstruccionSistema(
      rol,
      DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)),
    );

  const CONTRATO = '3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607';
  const OTRO_CONTRATO = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

  const contratosInquilino = (
    contratos: Array<{ contratoId: string; estado: string }> = [
      { contratoId: CONTRATO, estado: 'ACTIVO' },
    ],
  ): ResultadoParaModelo => ({
    herramienta: 'mis_contratos',
    resultado: {
      ok: true,
      datos: { total: contratos.length, contratos },
    },
  });

  async function pedir(
    rol: RolAsistente,
    mensaje: string,
    resultados: ResultadoParaModelo[] = [],
    historial: { autor: 'USUARIO' | 'ASISTENTE'; texto: string }[] = [],
  ): Promise<Record<string, unknown>> {
    const r = await new CanalIaFalso().llamar({
      tarea: 'asistente-paso',
      modelo: 'modelo-falso',
      instruccionSistema: instruccion(rol),
      texto: construirTextoPaso({ historial, mensaje, resultados }),
      tiempoMaximoMs: 1000,
    });
    return JSON.parse(r.texto) as Record<string, unknown>;
  }

  describe('INQUILINO', () => {
    it.each([
      '¿Cuánto debo?',
      'cuanto debo',
      '¿Tengo algún adeudo?',
      '¿Cuándo es mi próximo pago?',
      'cuando pago',
      '¿Cuándo vence?',
      'CUÁNTO DEBO',
    ])(
      '"%s" → primero mis_contratos (mi_estado_de_cuenta pide contrato_id y no se puede saber sin leerlos)',
      async (mensaje) => {
        expect(await pedir('INQUILINO', mensaje)).toEqual({
          tipo: 'USAR_HERRAMIENTA',
          herramienta: 'mis_contratos',
          parametros: {},
        });
      },
    );

    it('con sus contratos ya leídos, "¿Cuánto debo?" → mi_estado_de_cuenta con el contrato_id del contrato ACTIVO', async () => {
      expect(
        await pedir('INQUILINO', '¿Cuánto debo?', [
          contratosInquilino([
            { contratoId: OTRO_CONTRATO, estado: 'VENCIDO' },
            { contratoId: CONTRATO, estado: 'ACTIVO' },
          ]),
        ]),
      ).toEqual({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'mi_estado_de_cuenta',
        parametros: { contrato_id: CONTRATO },
      });
    });

    it('sin un contrato ACTIVO usa el primero de la lista', async () => {
      expect(
        await pedir('INQUILINO', '¿Cuándo es mi próximo pago?', [
          contratosInquilino([
            { contratoId: OTRO_CONTRATO, estado: 'VENCIDO' },
          ]),
        ]),
      ).toMatchObject({
        herramienta: 'mi_estado_de_cuenta',
        parametros: { contrato_id: OTRO_CONTRATO },
      });
    });

    it('"Muéstrame mi último recibo" → mis_contratos y luego mis_recibos con el contrato_id', async () => {
      expect(await pedir('INQUILINO', 'Muéstrame mi último recibo')).toEqual({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'mis_contratos',
        parametros: {},
      });
      expect(
        await pedir('INQUILINO', 'Muéstrame mi último recibo', [
          contratosInquilino(),
        ]),
      ).toEqual({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'mis_recibos',
        parametros: { contrato_id: CONTRATO },
      });
    });

    it('con el resultado del estado de cuenta responde copiando la primera cifra *_cop', async () => {
      const r = await pedir('INQUILINO', '¿Cuánto debo?', [
        contratosInquilino(),
        {
          herramienta: 'mi_estado_de_cuenta',
          resultado: {
            ok: true,
            datos: {
              saldo_en_mora_cop: '$1.500.000',
              periodos: [{ canon_cop: '$1.500.000' }],
            },
          },
        },
      ]);
      expect(r).toEqual({
        tipo: 'RESPONDER',
        texto: 'Esto es lo que encontré: $1.500.000.',
      });
    });

    it('con el resultado de los recibos también responde (no repite la herramienta)', async () => {
      const r = await pedir('INQUILINO', 'Muéstrame mi último recibo', [
        contratosInquilino(),
        {
          herramienta: 'mis_recibos',
          resultado: {
            ok: true,
            datos: { recibos: [{ monto_cop: '$900.000' }] },
          },
        },
      ]);
      expect(r.tipo).toBe('RESPONDER');
      expect(String(r.texto)).toContain('$900.000');
    });

    it('si no tiene contratos vinculados o la lectura falló, responde sin inventar un contrato_id', async () => {
      const sinContratos = await pedir('INQUILINO', '¿Cuánto debo?', [
        contratosInquilino([]),
      ]);
      expect(sinContratos.tipo).toBe('RESPONDER');
      const fallo = await pedir('INQUILINO', '¿Cuánto debo?', [
        {
          herramienta: 'mis_contratos',
          resultado: { ok: false, error: 'ERROR', mensaje: 'x' },
        },
      ]);
      expect(fallo.tipo).toBe('RESPONDER');
      // Un id que no es UUID no se usa.
      const raro = await pedir('INQUILINO', '¿Cuánto debo?', [
        contratosInquilino([{ contratoId: 'no-es-uuid', estado: 'ACTIVO' }]),
      ]);
      expect(raro.tipo).toBe('RESPONDER');
    });

    it('"contrato" → mis_contratos, y con sus resultados responde (no encadena otra herramienta)', async () => {
      expect(await pedir('INQUILINO', 'Muéstrame mi contrato')).toEqual({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'mis_contratos',
        parametros: {},
      });
      const r = await pedir('INQUILINO', 'Muéstrame mi contrato', [
        contratosInquilino(),
      ]);
      expect(r.tipo).toBe('RESPONDER');
    });

    it('lo legal sigue igual: consultar_base_legal con el mensaje como consulta', async () => {
      expect(
        await pedir('INQUILINO', '¿Qué dice la ley del preaviso?'),
      ).toEqual({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'consultar_base_legal',
        parametros: { consulta: '¿Qué dice la ley del preaviso?' },
      });
    });

    it('"pagos", "validar", "comprobante", "mora" o "quién me debe" NUNCA piden una herramienta de arrendador', async () => {
      const permitidas = nombresDe('INQUILINO');
      for (const mensaje of [
        '¿Qué pagos hay?',
        'tengo algo por VALIDAR',
        'revisar un comprobante',
        '¿Quién está en mora?',
        'quien me debe plata',
        'dime los deudores',
        'buenos días',
        '¿Cuánto debo?',
        '¿Cuándo es mi próximo pago?',
        'Muéstrame mi último recibo',
        'muéstrame mis contratos',
        'qué dice la ley',
      ]) {
        for (const resultados of [[], [contratosInquilino()]]) {
          const r = await pedir('INQUILINO', mensaje, resultados);
          if (r.tipo === 'USAR_HERRAMIENTA') {
            expect(permitidas).toContain(r.herramienta);
          }
        }
      }
      expect(await pedir('INQUILINO', '¿Qué pagos hay?')).toMatchObject({
        tipo: 'RESPONDER',
      });
    });

    it('solo mira el mensaje actual, no el historial', async () => {
      const r = await pedir(
        'INQUILINO',
        'hola',
        [],
        [{ autor: 'USUARIO', texto: '¿cuánto debo?' }],
      );
      expect(r.tipo).toBe('RESPONDER');
    });
  });

  describe('ARRENDADOR (sin cambios)', () => {
    it.each([
      ['¿Quién está en mora?', 'resumen_panel'],
      ['quien me debe plata', 'resumen_panel'],
      ['Dime los DEUDORES', 'resumen_panel'],
      ['¿Qué pagos hay?', 'pagos_por_validar'],
      ['tengo algo por VALIDAR', 'pagos_por_validar'],
      ['revisar un comprobante', 'pagos_por_validar'],
      ['muéstrame mis contratos', 'listar_contratos'],
      ['qué dice la ley', 'consultar_base_legal'],
    ])('"%s" → %s', async (mensaje, herramienta) => {
      expect(await pedir('ARRENDADOR', mensaje)).toMatchObject({
        tipo: 'USAR_HERRAMIENTA',
        herramienta,
      });
    });

    it.each(['¿Cuánto debo?', 'Muéstrame mi último recibo', 'cuando vence'])(
      '"%s" sigue sin coincidir con nada (respuesta de ayuda, sin herramienta del inquilino)',
      async (mensaje) => {
        expect(await pedir('ARRENDADOR', mensaje)).toMatchObject({
          tipo: 'RESPONDER',
        });
      },
    );

    it('con resultados copia la primera cifra *_cop, como siempre', async () => {
      const r = await pedir('ARRENDADOR', '¿quién me debe?', [
        {
          herramienta: 'resumen_panel',
          resultado: { ok: true, datos: { saldo_cop: '$1.500.000' } },
        },
      ]);
      expect(r).toEqual({
        tipo: 'RESPONDER',
        texto: 'Esto es lo que encontré: $1.500.000.',
      });
    });
  });
});
