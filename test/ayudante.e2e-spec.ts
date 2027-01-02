import { Logger } from '@nestjs/common';
import { Ayudante, codigoDe, invitarYAceptar, TODOS } from './ayudante.datos';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

interface Invitado {
  codigo: string;
  ayudante: { id: string; estado: string; cuenta: string | null };
}

describe('Alguien que te ayude: invitar, aceptar y quitar (e2e, BK4 J3)', () => {
  let prueba: AppDePrueba;
  let dueno: Escenario;
  let paola: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    dueno = await Escenario.crear(prueba.app, 'Rosalba Quintanilla');
    paola = await Escenario.crear(prueba.app, 'Paola Andrea Ríos');
  });

  const PEDIDO = { nombre: 'Paola', permisos: ['PAGOS'] };
  const invitar = async (quien = dueno, pedido: object = PEDIDO) =>
    (await quien.post('/ayudantes', pedido).expect(201)).body as Invitado;
  const aceptar = (codigo: string, quien = paola) =>
    quien.post('/ayudantes/invitaciones/aceptar', { codigo });
  const abrir = (codigo: string, quien = paola) =>
    quien.post('/ayudantes/invitaciones/abrir', { codigo });
  const hechos = (tipo: 'AYUDANTE_ACEPTADO' | 'AYUDANTE_QUITADO') =>
    prueba.prisma.hecho.count({ where: { tipo } });

  it('el dueño invita, la otra persona ve de quién es y qué podrá hacer, y acepta con su cuenta', async () => {
    const { codigo, ayudante } = await invitar();
    expect(codigo).toMatch(/^AY(-[A-HJ-NP-Z2-9]{4}){4}$/);
    expect(ayudante).toMatchObject({ estado: 'POR_ACEPTAR', cuenta: null });

    const abierta = await abrir(codigo).expect(200);
    expect(abierta.body).toEqual({
      a_quien: 'Rosalba Quintanilla',
      como_te_dice: 'Paola',
      permisos: ['PAGOS'],
      vence_en: expect.any(String) as string,
    });
    const dias =
      (Date.parse((abierta.body as { vence_en: string }).vence_en) -
        Date.now()) /
      86_400_000;
    expect(dias).toBeGreaterThan(6.9);
    expect(dias).toBeLessThanOrEqual(7);
    // Abrir no acepta.
    expect((await paola.get('/ayudantes/a-quien-ayudo')).body).toEqual([]);

    // Se puede escribir sin guiones y en minúsculas.
    const aceptada = await aceptar(
      ` ${codigo.replaceAll('-', ' ').toLowerCase()} `,
    ).expect(200);
    const suya = {
      acceso_id: ayudante.id,
      a_quien: 'Rosalba Quintanilla',
      como_te_dice: 'Paola',
      permisos: ['PAGOS'],
      desde: expect.any(String) as string,
    };
    expect(aceptada.body).toEqual(suya);
    expect((await paola.get('/ayudantes/a-quien-ayudo')).body).toEqual([suya]);
    expect((await dueno.get('/ayudantes').expect(200)).body).toEqual([
      expect.objectContaining({
        id: ayudante.id,
        nombre: 'Paola',
        estado: 'ACTIVO',
        cuenta: 'Paola Andrea Ríos',
      }),
    ]);
    expect(
      await prueba.prisma.alerta.findMany({
        select: { tipo: true, arrendador_id: true, mensaje: true },
      }),
    ).toEqual([
      {
        tipo: 'AYUDANTE_ACEPTO',
        arrendador_id: dueno.arrendadorId,
        mensaje: 'Paola ya te puede ayudar con tus arriendos.',
      },
    ]);
  });

  it('el código solo sale una vez: en la base queda su huella, y ni él ni ella salen en registros, hechos o errores', async () => {
    const dicho: unknown[] = [];
    const espias = (['log', 'warn', 'error', 'debug'] as const).map((nivel) =>
      jest
        .spyOn(Logger.prototype, nivel)
        .mockImplementation((...partes: unknown[]) => void dicho.push(partes)),
    );
    const { codigo } = await invitar();
    const limpio = codigo.slice(3).replaceAll('-', '');
    const errores = [
      (await abrir(codigo, dueno).expect(409)).body as object,
      (await abrir(`${codigo.slice(0, -1)}1`).expect(404)).body as object,
    ];
    await aceptar(codigo).expect(200);
    espias.forEach((e) => e.mockRestore());

    const { codigo_hash, ...fila } =
      await prueba.prisma.accesoAyudante.findFirstOrThrow();
    expect(codigo_hash).toMatch(/^[0-9a-f]{64}$/);
    const todo = JSON.stringify([
      fila,
      dicho,
      errores,
      await prueba.prisma.hecho.findMany({
        select: { antes: true, despues: true, tipo: true },
      }),
      await prueba.prisma.alerta.findMany(),
      (await dueno.get('/ayudantes')).body,
      (await dueno.get('/cuenta/mis-datos')).body,
    ]);
    for (const secreto of [codigo, limpio, codigo_hash]) {
      expect(todo).not.toContain(secreto);
    }
  });

  it('un código inventado, vencido, quitado o usado por otra cuenta da el mismo 404', async () => {
    const otra = await Escenario.crear(prueba.app, 'Lina Cabal');
    const quitada = await invitar();
    await dueno.post(`/ayudantes/${quitada.ayudante.id}/quitar`).expect(204);
    const vencida = await invitar();
    await prueba.prisma.accesoAyudante.update({
      where: { id: vencida.ayudante.id },
      data: { vence_en: new Date(Date.now() - 1) },
    });
    const usada = await invitar();
    await aceptar(usada.codigo, otra).expect(200);

    const cuerpos = new Set<string>();
    for (const [codigo, pedir] of [
      [quitada.codigo, aceptar],
      [vencida.codigo, abrir],
      ['AY-AAAA-AAAA-AAAA-AAAA', aceptar],
      [usada.codigo, abrir],
    ] as const) {
      const r = await pedir(codigo).expect(404);
      cuerpos.add(JSON.stringify(r.body));
    }
    expect([...cuerpos]).toHaveLength(1);
    expect([...cuerpos][0]).toContain('CODIGO_NO_SIRVE');
    expect((await dueno.get('/ayudantes')).body).toEqual([
      expect.objectContaining({ id: vencida.ayudante.id, estado: 'VENCIDA' }),
      expect.objectContaining({ id: usada.ayudante.id, estado: 'ACTIVO' }),
    ]);
  });

  it('cinco códigos malos seguidos bloquean esa cuenta, aunque el sexto sea bueno', async () => {
    const { codigo } = await invitar();
    for (let i = 0; i < 5; i += 1) await abrir('cualquier cosa').expect(404);
    expect(codigoDe(await aceptar(codigo).expect(429))).toBe(
      'DEMASIADOS_INTENTOS',
    );
    // A otra cuenta no le pasa nada.
    await aceptar(codigo, await Escenario.crear(prueba.app)).expect(200);
  });

  it('nadie se invita a sí mismo, y una cuenta de quien vive ahí no puede aceptar', async () => {
    const { codigo } = await invitar();
    expect(codigoDe(await aceptar(codigo, dueno).expect(409))).toBe(
      'ES_TU_INVITACION',
    );
    const { inquilino } = await dueno.vinculado();
    await dueno
      .post('/ayudantes/invitaciones/aceptar', { codigo }, inquilino)
      .expect(401);
    await aceptar(codigo).expect(200);
  });

  it('aceptar dos veces, seguidas o a la vez, deja un acceso, un hecho y un aviso', async () => {
    const { codigo, ayudante } = await invitar();
    const dos = await Promise.all([aceptar(codigo), aceptar(codigo)]);
    dos.push(await aceptar(codigo));
    for (const r of dos) {
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ acceso_id: ayudante.id });
    }
    expect(await hechos('AYUDANTE_ACEPTADO')).toBe(1);
    expect(await prueba.prisma.alerta.count()).toBe(1);
  });

  it('si dos cuentas aceptan la misma a la vez, gana una', async () => {
    const otra = await Escenario.crear(prueba.app, 'Lina Cabal');
    const { codigo } = await invitar();
    const dos = await Promise.all([aceptar(codigo), aceptar(codigo, otra)]);
    expect(dos.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await hechos('AYUDANTE_ACEPTADO')).toBe(1);
  });

  it('un solo acceso vivo por pareja, también con dos invitaciones a la vez; quitado, se puede volver', async () => {
    const [a, b] = [await invitar(), await invitar()];
    const dos = await Promise.all([aceptar(a.codigo), aceptar(b.codigo)]);
    expect(dos.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(codigoDe(dos.find((r) => r.status === 409)!)).toBe('YA_LE_AYUDAS');
    const [suyo] = (await paola.get('/ayudantes/a-quien-ayudo')).body as {
      acceso_id: string;
    }[];
    await dueno.post(`/ayudantes/${suyo.acceso_id}/quitar`).expect(204);
    await invitarYAceptar(dueno, paola, ['ARREGLOS']);
    expect((await paola.get('/ayudantes/a-quien-ayudo')).body).toEqual([
      expect.objectContaining({ permisos: ['ARREGLOS'] }),
    ]);
  });

  it('hasta cinco personas, contando las invitaciones sin responder, también con varias a la vez', async () => {
    const todas = await Promise.all(
      Array.from({ length: 8 }, () => dueno.post('/ayudantes', PEDIDO)),
    );
    expect(todas.filter((r) => r.status === 201)).toHaveLength(5);
    for (const r of todas.filter((r) => r.status !== 201)) {
      expect(r.status).toBe(409);
      expect(codigoDe(r)).toBe('DEMASIADOS_AYUDANTES');
    }
    // Aceptar una no libera un lugar; una que vence o se quita, sí.
    const [una, otra, tercera] = todas
      .filter((r) => r.status === 201)
      .map((r) => r.body as Invitado);
    await aceptar(una.codigo).expect(200);
    await dueno.post('/ayudantes', PEDIDO).expect(409);
    await prueba.prisma.accesoAyudante.update({
      where: { id: otra.ayudante.id },
      data: { vence_en: new Date(Date.now() - 1) },
    });
    await dueno.post('/ayudantes', PEDIDO).expect(201);
    await dueno.post(`/ayudantes/${tercera.ayudante.id}/quitar`).expect(204);
    await dueno.post('/ayudantes', PEDIDO).expect(201);
    await dueno.post('/ayudantes', PEDIDO).expect(409);
    // El tope es de cada dueño.
    await invitar(paola);
  });

  it.each([
    [{ nombre: 'Paola' }],
    [{ nombre: 'Paola', permisos: [] }],
    [{ nombre: 'Paola', permisos: ['PAGOS', 'PAGOS'] }],
    [{ nombre: 'Paola', permisos: ['TODO'] }],
    [{ nombre: '   ', permisos: ['PAGOS'] }],
    [{ nombre: 'P'.repeat(41), permisos: ['PAGOS'] }],
    [{ nombre: 'Paola 3001234567', permisos: ['PAGOS'] }],
    [{ nombre: 'paola@correo.com', permisos: ['PAGOS'] }],
  ])('no invita con %j', async (pedido) => {
    expect(codigoDe(await dueno.post('/ayudantes', pedido).expect(400))).toBe(
      'VALIDACION',
    );
  });

  it('al quitarlo deja de servir en la petición siguiente, y a la otra persona se le avisa', async () => {
    const ayuda = await Ayudante.crear(prueba.app, dueno);
    await ayuda.get('/contratos').expect(200);
    await dueno.post(`/ayudantes/${ayuda.acceso}/quitar`).expect(204);
    expect(codigoDe(await ayuda.get('/contratos').expect(404))).toBe(
      'ACCESO_NO_ENCONTRADO',
    );
    expect((await dueno.get('/ayudantes')).body).toEqual([]);
    expect(
      await prueba.prisma.alerta.findMany({
        where: { arrendador_id: ayuda.cuenta.arrendadorId },
        select: { tipo: true },
      }),
    ).toEqual([{ tipo: 'AYUDANTE_SE_CERRO' }]);
  });

  it('quien ayuda también puede salirse; quitar lo ajeno, lo inventado o lo ya quitado da el mismo 404', async () => {
    const ayuda = await Ayudante.crear(prueba.app, dueno);
    const ajeno = await paola.post(`/ayudantes/${ayuda.acceso}/quitar`);
    const dos = await Promise.all([
      ayuda.cuenta.post(`/ayudantes/${ayuda.acceso}/quitar`),
      dueno.post(`/ayudantes/${ayuda.acceso}/quitar`),
    ]);
    expect(dos.map((r) => r.status).sort()).toEqual([204, 404]);
    const inventado = await dueno.post(
      `/ayudantes/${dueno.arrendadorId}/quitar`,
    );
    for (const r of [ajeno, inventado, dos.find((r) => r.status === 404)!]) {
      expect(codigoDe(r)).toBe('ACCESO_NO_ENCONTRADO');
    }
    expect(await hechos('AYUDANTE_QUITADO')).toBe(1);
    await ayuda.get('/contratos').expect(404);
  });

  it('la baja de cualquiera de los dos lo cierra', async () => {
    const baja = (quien: Escenario) =>
      quien
        .post('/cuenta/baja', {
          contrasena: 'clave123',
          entiendo: true,
        })
        .expect(200);
    const unaAyuda = await Ayudante.crear(prueba.app, dueno);
    await baja(unaAyuda.cuenta);
    expect((await dueno.get('/ayudantes')).body).toEqual([]);

    const otraAyuda = await Ayudante.crear(prueba.app, dueno);
    const { codigo } = await invitar();
    await baja(dueno);
    await otraAyuda.get('/contratos').expect(404);
    await aceptar(codigo).expect(404);
    expect(
      (await otraAyuda.cuenta.get('/ayudantes/a-quien-ayudo')).body,
    ).toEqual([]);
  });

  it('aceptar mientras se cierra la cuenta del dueño o la propia no deja un acceso vivo de una cuenta cerrada', async () => {
    for (const cierra of ['dueno', 'ayudante'] as const) {
      const d = await Escenario.crear(prueba.app);
      const a = await Escenario.crear(prueba.app);
      const { codigo } = await invitar(d);
      const [acepto, cerro] = await Promise.all([
        aceptar(codigo, a),
        (cierra === 'dueno' ? d : a).post('/cuenta/baja', {
          contrasena: 'clave123',
          entiendo: true,
        }),
      ]);
      expect([200, 401, 404]).toContain(acepto.status);
      expect(cerro.status).toBe(200);
      expect(
        await prueba.prisma.accesoAyudante.count({
          where: {
            quitado_en: null,
            ayudante_id: { not: null },
            OR: [
              { arrendador: { baja_en: { not: null } } },
              { ayudante: { baja_en: { not: null } } },
            ],
          },
        }),
      ).toBe(0);
    }
  });

  it('el inicio de quien ayuda trae solo lo de sus permisos', async () => {
    await dueno.contrato();
    const claves = async (permisos: typeof TODOS) => {
      const ayuda = await Ayudante.crear(prueba.app, dueno, permisos);
      const { pagos, arreglos, contratos, ...siempre } = (
        await ayuda.get('/ayudantes/inicio').expect(200)
      ).body as Record<string, unknown>;
      expect(Object.keys(siempre).sort()).toEqual([
        'contratos_por_decidir',
        'contratos_por_vencer',
        'ocupacion',
        'permisos',
      ]);
      return [pagos, arreglos, contratos].map((x) => x !== null);
    };
    expect(await claves(['PAGOS'])).toEqual([true, false, false]);
    expect(await claves(['ARREGLOS'])).toEqual([false, true, false]);
    expect(await claves(['CONTRATOS'])).toEqual([false, false, true]);
    await dueno.get('/ayudantes/inicio').expect(404);
  });
});
