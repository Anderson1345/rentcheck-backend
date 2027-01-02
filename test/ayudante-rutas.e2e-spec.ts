import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { PermisoAyudante } from '@prisma/client';
import request from 'supertest';
import { Ayudante, TODOS } from './ayudante.datos';
import { NO_PUEDE, PUEDE } from './ayudante-rutas.datos';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';

type Metodo = 'get' | 'post' | 'patch' | 'put' | 'delete';

// BK4 J3 (R22): cerrado por defecto. Ninguna ruta acepta a quien ayuda si alguien no lo decidió a propósito.
describe('Quien ayuda solo entra a lo marcado (e2e, BK4 J3)', () => {
  let prueba: AppDePrueba;
  let dueno: Escenario;
  let paola: Ayudante;
  let inquilino: string;

  beforeAll(async () => {
    prueba = await levantarApp();
    dueno = await Escenario.crear(prueba.app);
    inquilino = (await dueno.vinculado()).inquilino;
    paola = await Ayudante.crear(prueba.app, dueno);
  });
  afterAll(() => prueba.cerrar());

  const pedir = (ruta: string, token: string | null, acceso?: string) => {
    const [metodo, camino] = ruta.split(' ');
    const peticion = request(prueba.app.getHttpServer())[
      metodo.toLowerCase() as Metodo
    ](camino.replace(/:\w+/g, () => randomUUID()));
    if (token) void peticion.set('Authorization', `Bearer ${token}`);
    return acceso === undefined ? peticion : peticion.set('X-Ayudo-A', acceso);
  };
  const resultado = async (...args: Parameters<typeof pedir>) => {
    const { status, body } = await pedir(...args);
    return `${status} ${(body as { codigo?: string }).codigo}`;
  };
  const NO_PUEDES = '403 NO_LO_PUEDES_HACER';
  const NO_ESTA = '404 ACCESO_NO_ENCONTRADO';
  const marcadas = Object.entries(PUEDE).flatMap(([permiso, rutas]) =>
    rutas.map((ruta) => ({ ruta, permiso })),
  );

  it('cada ruta de la aplicación está decidida, una sola vez', () => {
    const { router } = prueba.app.getHttpAdapter().getInstance() as {
      router: {
        stack: {
          route?: { path: string; methods: Record<string, boolean> };
        }[];
      };
    };
    const registradas = router.stack.flatMap(({ route }) =>
      route
        ? Object.keys(route.methods).map(
            (m) => `${m.toUpperCase()} ${route.path}`,
          )
        : [],
    );
    const decididas = [...marcadas.map((m) => m.ruta), ...NO_PUEDE];
    expect(registradas.length).toBeGreaterThan(300);
    expect([...decididas].sort()).toEqual([...registradas].sort());
  });

  it('lo no marcado es 403, aunque tenga todos los permisos, y no dice si el acceso existe', async () => {
    const mal: string[] = [];
    for (const ruta of NO_PUEDE) {
      for (const [token, acceso] of [
        [paola.cuenta.token, paola.acceso],
        [paola.cuenta.token, randomUUID()],
        [inquilino, paola.acceso],
        [null, ''],
      ] as const) {
        const r = await resultado(ruta, token, acceso);
        if (r !== NO_PUEDES) mal.push(`${ruta}: ${r}`);
      }
    }
    expect(mal).toEqual([]);
  });

  it('lo marcado entra con su permiso y solo con ese', async () => {
    const con = {
      PAGOS: await Ayudante.crear(prueba.app, dueno, ['PAGOS']),
      ARREGLOS: await Ayudante.crear(prueba.app, dueno, ['ARREGLOS']),
      CONTRATOS: await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']),
    } satisfies Record<PermisoAyudante, Ayudante>;
    const mal: string[] = [];
    for (const { ruta, permiso } of marcadas) {
      for (const suyo of TODOS) {
        const { cuenta, acceso } = con[suyo];
        const r = await resultado(ruta, cuenta.token, acceso);
        const debeEntrar = permiso === 'SIEMPRE' || permiso === suyo;
        const entro = r !== NO_PUEDES && r !== NO_ESTA && !r.startsWith('401');
        if (entro !== debeEntrar) mal.push(`${ruta} con ${suyo}: ${r}`);
      }
    }
    expect(mal).toEqual([]);
  });

  it('en lo marcado, un acceso que no sirve da siempre el mismo 404', async () => {
    const otra = await Escenario.crear(prueba.app, 'Gonzalo Peñaranda');
    const invitacion = (
      await otra
        .post('/ayudantes', { nombre: 'Lina', permisos: TODOS })
        .expect(201)
    ).body as { ayudante: { id: string } };
    const quitada = await Ayudante.crear(prueba.app, otra);
    await otra.post(`/ayudantes/${quitada.acceso}/quitar`).expect(204);
    const malos: [string, string][] = [
      // De otra persona, aunque esté vivo; y el dueño tampoco lo usa.
      [otra.token, paola.acceso],
      [dueno.token, paola.acceso],
      [quitada.cuenta.token, quitada.acceso],
      // Sin aceptar.
      [paola.cuenta.token, invitacion.ayudante.id],
      [otra.token, invitacion.ayudante.id],
      [paola.cuenta.token, randomUUID()],
      [paola.cuenta.token, ''],
      [paola.cuenta.token, 'nada'],
      [paola.cuenta.token, `${paola.acceso}, ${paola.acceso}`],
      [paola.cuenta.token, `${paola.acceso}' OR '1'='1`],
    ];
    const cuerpos = new Set<string>();
    for (const { ruta } of marcadas) {
      for (const [token, acceso] of malos) {
        const { status, body } = await pedir(ruta, token, acceso);
        cuerpos.add(`${status} ${JSON.stringify(body)}`);
      }
    }
    expect([...cuerpos]).toHaveLength(1);
    expect([...cuerpos][0]).toContain('"codigo":"ACCESO_NO_ENCONTRADO"');
  });

  it('el encabezado dos veces en la misma petición no abre nada', async () => {
    const servidor = prueba.app.getHttpServer() as unknown as Server;
    await new Promise<void>((listo) => servidor.listen(0, listo));
    try {
      const { port } = servidor.address() as AddressInfo;
      const respuesta = await new Promise<string>((resolver, fallar) => {
        let todo = '';
        const socket = connect(port, '127.0.0.1', () =>
          socket.write(
            [
              'GET /contratos HTTP/1.1',
              'Host: localhost',
              `Authorization: Bearer ${paola.cuenta.token}`,
              `X-Ayudo-A: ${paola.acceso}`,
              `X-Ayudo-A: ${paola.acceso}`,
              'Connection: close',
              '\r\n',
            ].join('\r\n'),
          ),
        );
        socket.on('data', (d) => (todo += d.toString()));
        socket.on('end', () => resolver(todo));
        socket.on('error', fallar);
      });
      expect(respuesta).toContain('404 Not Found');
      expect(respuesta).toContain('ACCESO_NO_ENCONTRADO');
    } finally {
      await new Promise((listo) => servidor.close(listo));
    }
  });

  it('sin sesión, con una vencida o con la cuenta de quien vive ahí no entra', async () => {
    for (const { ruta } of marcadas) {
      for (const token of [null, 'inventado', inquilino]) {
        expect((await pedir(ruta, token, paola.acceso)).status).toBe(401);
      }
    }
  });

  it('no se encadena: con el acceso de Paola no se llega a quien ayuda el dueño', async () => {
    const abuela = await Escenario.crear(prueba.app, 'Ofelia Montes');
    const delDueno = await dueno
      .post('/ayudantes/invitaciones/aceptar', {
        codigo: (
          (
            await abuela
              .post('/ayudantes', { nombre: 'Rosa', permisos: TODOS })
              .expect(201)
          ).body as { codigo: string }
        ).codigo,
      })
      .expect(200);
    const { acceso_id } = delDueno.body as { acceso_id: string };
    const { id } = await abuela.contrato();
    expect(
      await resultado('GET /contratos', paola.cuenta.token, acceso_id),
    ).toBe(NO_ESTA);
    // Por el dueño ve lo del dueño, no lo de la abuela.
    await paola.get(`/contratos/${id}`).expect(404);
  });

  it('sin el encabezado, su propia cuenta sigue siendo su cuenta', async () => {
    const { body } = await paola.cuenta.get('/contratos').expect(200);
    expect(body).toEqual([]);
    expect((await paola.get('/contratos').expect(200)).body).toHaveLength(1);
  });
});
