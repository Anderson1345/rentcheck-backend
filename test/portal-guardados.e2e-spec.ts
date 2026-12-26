import request from 'supertest';
import { elArrendador } from '../src/hecho/registrar-hecho';
import { cerrarAnuncio } from '../src/anuncio/cerrar-anuncio';
import type { AnuncioGuardadoDto } from '../src/portal/dto/portal.dto';
import { MAXIMO_GUARDADOS } from '../src/portal/guardados.service';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  LUGAR_PRIVADO,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';
import { sembrarAnuncios } from './portal-busqueda.datos';

const RUTA = '/inquilino/guardados';

describe('Guardar anuncios (BK3 H4)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let persona: QuienBusca;
  let anuncio: AnuncioDePrueba;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    persona = await quienBusca(e);
    anuncio = await anuncioPublicado(e);
  });

  const guardar = (codigo: string, quien = persona) =>
    e.post(`${RUTA}/${codigo}`, {}, quien.token);
  const quitar = (codigo: string, quien = persona) =>
    e.eliminar(`${RUTA}/${codigo}`, quien.token);
  const listar = async (quien = persona) =>
    (await e.get(RUTA, quien.token).expect(200)).body as AnuncioGuardadoDto[];

  it('guarda, lista y quita; repetir no hace nada, ni a la vez', async () => {
    const dos = await Promise.all([
      guardar(anuncio.codigo),
      guardar(anuncio.codigo.toLowerCase()),
    ]);
    expect(dos.map(({ status }) => status)).toEqual([200, 200]);
    expect(dos[1].body).toEqual({ codigo: anuncio.codigo, guardado: true });
    const otro = await anuncioPublicado(e);
    await guardar(otro.codigo).expect(200);

    const lista = await listar();
    expect(lista.map(({ codigo }) => codigo)).toEqual([
      otro.codigo,
      anuncio.codigo,
    ]);
    expect(lista[1]).toMatchObject({
      estado: 'VISIBLE',
      aviso: null,
      titulo: 'Apartamento de 2 habitaciones',
      barrio: 'Niza',
      anuncio: {
        codigo: anuncio.codigo,
        al_mes: { total_centavos: 153_000_000 },
        fotos: [{ url: expect.stringContaining('https://') as string }],
      },
    });
    await quitar(otro.codigo).expect(200, {
      codigo: otro.codigo,
      guardado: false,
    });
    await quitar(otro.codigo).expect(200);
    expect(await listar()).toHaveLength(1);
  });

  it('cada quien ve y quita solo los suyos, y hace falta la cuenta de quien busca', async () => {
    const otra = await quienBusca(e);
    await guardar(anuncio.codigo).expect(200);
    expect(await listar(otra)).toEqual([]);
    await quitar(anuncio.codigo, otra).expect(200);
    expect(await listar()).toHaveLength(1);
    await request(prueba.app.getHttpServer()).get(RUTA).expect(401);
    await e.get(RUTA).expect(401);
    await e.post(`${RUTA}/${anuncio.codigo}`).expect(401);
  });

  it('uno que ya no se ve sigue en la lista: «Ya se arrendó» o «Ahora no está disponible», sin fotos ni precio', async () => {
    const pausado = await anuncioPublicado(e);
    const quitado = await anuncioPublicado(e);
    const enRevision = await anuncioPublicado(e);
    for (const { codigo } of [anuncio, pausado, quitado, enRevision]) {
      await guardar(codigo).expect(200);
    }
    await prueba.prisma.anuncio.update({
      where: { id: pausado.id },
      data: { estado: 'PAUSADO' },
    });
    await prueba.prisma.anuncio.update({
      where: { id: enRevision.id },
      data: { oculto_en: new Date() },
    });
    for (const [cual, motivo] of [
      [anuncio, 'SE_ARRENDO'],
      [quitado, 'LO_QUITO'],
    ] as const) {
      await prueba.prisma.$transaction((tx) =>
        cerrarAnuncio(tx, cual.id, {
          motivo,
          quien: elArrendador(e.arrendadorId),
        }),
      );
    }
    prueba.bucket.lotesFirmados = 0;
    const respuesta = await e.get(RUTA, persona.token).expect(200);
    const lista = respuesta.body as AnuncioGuardadoDto[];
    expect(
      lista.map(({ codigo, estado, aviso, titulo, anuncio: cuerpo }) => ({
        codigo,
        estado,
        aviso,
        titulo,
        cuerpo,
      })),
    ).toEqual(
      [
        [enRevision, 'NO_DISPONIBLE', 'Ahora no está disponible'],
        [quitado, 'NO_DISPONIBLE', 'Ahora no está disponible'],
        [pausado, 'NO_DISPONIBLE', 'Ahora no está disponible'],
        [anuncio, 'YA_SE_ARRENDO', 'Ya se arrendó'],
      ].map(([cual, estado, aviso]) => ({
        codigo: (cual as AnuncioDePrueba).codigo,
        estado,
        aviso,
        titulo: 'Apartamento de 2 habitaciones',
        cuerpo: null,
      })),
    );
    expect(prueba.bucket.lotesFirmados).toBe(0);
    for (const privado of [
      'centavos',
      'https://',
      LUGAR_PRIVADO.direccion,
      'Gertrudis',
      'Quintanilla',
    ]) {
      expect(respuesta.text).not.toContain(privado);
    }

    // Guardarlo otra vez no lo quita ni falla; uno nuevo que no se ve, no se puede.
    await guardar(pausado.codigo).expect(200);
    const otra = await quienBusca(e);
    const no = await guardar(pausado.codigo, otra).expect(404);
    const inexistente = await guardar('ZZZZ9999').expect(404);
    expect(no.body).toEqual(inexistente.body);

    // Y si vuelve, vuelve completo.
    await prueba.prisma.anuncio.update({
      where: { id: pausado.id },
      data: { estado: 'PUBLICADO' },
    });
    expect(
      (await listar()).find(({ codigo }) => codigo === pausado.codigo),
    ).toMatchObject({ estado: 'VISIBLE', aviso: null });
  });

  it('hasta 100, también si llegan varios a la vez; la lista se firma de una sola vez', async () => {
    const codigos = await sembrarAnuncios(prueba.prisma, {
      cantidad: MAXIMO_GUARDADOS + 4,
      arrendadorId: e.arrendadorId,
      ahora: new Date(),
      rareza: 0,
    });
    const anuncios = await prueba.prisma.anuncio.findMany({
      where: { codigo: { in: codigos.slice(0, MAXIMO_GUARDADOS - 1) } },
      select: { id: true },
    });
    await prueba.prisma.anuncioGuardado.createMany({
      data: anuncios.map(({ id }) => ({
        inquilino_id: persona.id,
        anuncio_id: id,
      })),
    });
    const llegan = await Promise.all(
      codigos.slice(MAXIMO_GUARDADOS).map((codigo) => guardar(codigo)),
    );
    expect(llegan.map(({ status }) => status).sort()).toEqual([
      200, 409, 409, 409,
    ]);
    expect(
      llegan.find(({ status }) => status === 409)?.body as unknown,
    ).toMatchObject({
      codigo: 'MAXIMO_DE_GUARDADOS',
      detalles: { maximo: MAXIMO_GUARDADOS },
    });
    prueba.bucket.lotesFirmados = 0;
    expect(await listar()).toHaveLength(MAXIMO_GUARDADOS);
    expect(prueba.bucket.lotesFirmados).toBe(1);
  });

  it('si eliminan la unidad mientras alguien la guarda, o queda guardada o da 404: nunca un error', async () => {
    const [borrada, guardada] = await Promise.all([
      e.eliminar(anuncio.ruta),
      guardar(anuncio.codigo),
    ]);
    expect(borrada.status).toBe(200);
    expect([200, 404]).toContain(guardada.status);
    expect(await listar()).toEqual([]);
  });

  it('una cuenta que se acaba de cerrar no deja guardados sueltos', async () => {
    await prueba.prisma.inquilino.update({
      where: { id: persona.id },
      data: { baja_en: new Date() },
    });
    await guardar(anuncio.codigo).expect(401);
    expect(await prueba.prisma.anuncioGuardado.count()).toBe(0);
  });
});
