import { randomUUID } from 'crypto';
import request from 'supertest';
import { bloqueoPropio, hayBloqueo } from '../src/reporte/bloqueo';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

describe('Bloquear a alguien (BK3 H3)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let anuncio: AnuncioDePrueba;
  let persona: QuienBusca;
  let conversacion: string;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    anuncio = await anuncioPublicado(e);
    persona = await quienBusca(e);
    ({ id: conversacion } = await prueba.prisma.conversacion.create({
      data: { anuncio_id: anuncio.id, inquilino_id: persona.id },
    }));
  });

  const hay = (inquilinoId = persona.id) =>
    prueba.prisma.$transaction((tx) =>
      hayBloqueo(tx, e.arrendadorId, inquilinoId),
    );
  const deQuienArrienda = () => `/conversaciones/${conversacion}/bloqueo`;
  const deQuienBusca = () =>
    `/inquilino/conversaciones/${conversacion}/bloqueo`;
  const porCodigo = (codigo = anuncio.codigo) =>
    `/portal/anuncios/${codigo}/bloqueo`;

  it('cada lado pone y quita el suyo; hay bloqueo mientras quede uno', async () => {
    expect(await hay()).toBe(false);
    const puesto = await e.post(deQuienArrienda()).expect(200);
    expect(puesto.body).toEqual({ bloqueado: true });
    expect(await hay()).toBe(true);
    await e.post(deQuienBusca(), {}, persona.token).expect(200);
    const quitado = await e.eliminar(deQuienArrienda()).expect(200);
    expect(quitado.body).toEqual({ bloqueado: false });
    // Queda el del otro lado.
    expect(await hay()).toBe(true);
    await e.eliminar(deQuienBusca(), persona.token).expect(200);
    expect(await hay()).toBe(false);
  });

  it('es entre las dos personas, no por conversación, y no toca a nadie más', async () => {
    const otro = await anuncioPublicado(e);
    const { id } = await prueba.prisma.conversacion.create({
      data: { anuncio_id: otro.id, inquilino_id: persona.id },
    });
    await e.post(deQuienArrienda()).expect(200);
    expect(await prueba.prisma.bloqueo.count()).toBe(1);
    await e.eliminar(`/conversaciones/${id}/bloqueo`).expect(200);
    expect(await hay()).toBe(false);
    await e.post(deQuienArrienda()).expect(200);
    expect(await hay((await quienBusca(e)).id)).toBe(false);
  });

  it('repetirlo, también a la vez, deja uno solo; quitar el que no hay no es un error', async () => {
    const estados = await Promise.all(
      [1, 2, 3, 4].map(() =>
        e.post(deQuienArrienda()).then(({ status }) => status),
      ),
    );
    expect(estados).toEqual([200, 200, 200, 200]);
    expect(await prueba.prisma.bloqueo.count()).toBe(1);
    await e.eliminar(deQuienArrienda()).expect(200);
    await e.eliminar(deQuienArrienda()).expect(200);
  });

  it('quien busca también puede por el código del anuncio, sin haber preguntado', async () => {
    const otra = await quienBusca(e);
    await e.post(porCodigo(), {}, otra.token).expect(200);
    expect(await hay(otra.id)).toBe(true);
    await e.eliminar(porCodigo(), otra.token).expect(200);
    expect(await hay(otra.id)).toBe(false);
    await e.post(porCodigo('INVENTAD'), {}, otra.token).expect(404);
  });

  it('quien fue bloqueado no se entera: ni aviso, ni hecho, ni en la respuesta de su propio lado', async () => {
    const antes = [
      await prueba.prisma.alerta.count(),
      await prueba.prisma.hecho.count(),
    ];
    await e.post(deQuienArrienda()).expect(200);
    expect([
      await prueba.prisma.alerta.count(),
      await prueba.prisma.hecho.count(),
    ]).toEqual(antes);
    // Quitar el suyo, que no existe, responde igual que siempre y no quita el del otro.
    const r = await e.eliminar(deQuienBusca(), persona.token).expect(200);
    expect(r.body).toEqual({ bloqueado: false });
    expect(await hay()).toBe(true);
    const partes = {
      arrendadorId: e.arrendadorId,
      inquilinoId: persona.id,
    };
    expect(await bloqueoPropio(prueba.prisma, 'ARRENDADOR', partes)).toBe(true);
    expect(await bloqueoPropio(prueba.prisma, 'INQUILINO', partes)).toBe(false);
  });

  it('lo ajeno, lo inexistente y lo del otro lado dan el mismo 404; sin sesión, 401', async () => {
    const vecino = await Escenario.crear(prueba.app, 'Otra Persona');
    const otra = await quienBusca(e);
    const cuerpos = [
      await e.post(deQuienArrienda(), {}, vecino.token).expect(404),
      await e.post(`/conversaciones/${randomUUID()}/bloqueo`).expect(404),
      await e.eliminar(deQuienArrienda(), vecino.token).expect(404),
      await e.post(deQuienBusca(), {}, otra.token).expect(404),
      await e
        .post(
          `/inquilino/conversaciones/${randomUUID()}/bloqueo`,
          {},
          otra.token,
        )
        .expect(404),
    ].map(({ body }) => body as unknown);
    for (const cuerpo of cuerpos) expect(cuerpo).toEqual(cuerpos[0]);
    await e.post('/conversaciones/no-es-un-id/bloqueo').expect(404);
    await e.post(deQuienArrienda(), {}, persona.token).expect(401);
    await e.post(deQuienBusca()).expect(401);
    await request(prueba.app.getHttpServer()).post(porCodigo()).expect(401);
    expect(await prueba.prisma.bloqueo.count()).toBe(0);
  });

  it('espera al mensaje que ya se estaba escribiendo: después de responder, no entra ninguno', async () => {
    let bloqueo!: Promise<unknown>;
    let respondio = false;
    await prueba.prisma.$transaction(async (tx) => {
      // Así escribe la conversación: la bloquea, mira si hay bloqueo y guarda.
      await tx.$queryRaw`SELECT id FROM "Conversacion" WHERE id = ${conversacion}::uuid FOR UPDATE`;
      expect(await hayBloqueo(tx, e.arrendadorId, persona.id)).toBe(false);
      bloqueo = e.post(deQuienArrienda()).then(() => (respondio = true));
      await new Promise((listo) => setTimeout(listo, 300));
      expect(respondio).toBe(false);
      await tx.mensajeConversacion.create({
        data: {
          conversacion_id: conversacion,
          autor: 'INQUILINO',
          texto: 'Hola',
        },
      });
    });
    await bloqueo;
    expect(await hay()).toBe(true);
  });

  it('con el portal apagado, 404', async () => {
    const antes = process.env.PORTAL_ACTIVO;
    process.env.PORTAL_ACTIVO = 'no';
    try {
      await e.post(deQuienArrienda()).expect(404);
      await e.post(porCodigo(), {}, persona.token).expect(404);
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
  });
});
