import type { Prisma } from '@prisma/client';
import request from 'supertest';
import { NovedadesDeAnuncio } from '../src/anuncio/novedades-anuncio';
import type { FiltrosPortal } from '../src/anuncio/tipos';
import { sumarDiasUTC } from '../src/common/fechas-contrato.util';
import { inicioDelDiaBogota } from '../src/common/hoy-bogota.util';
import {
  avisarBusquedasDiarias,
  avisarNovedad,
  MAXIMO_AVISOS_AL_DIA,
} from '../src/portal/avisame/avisar';
import { AvisosDeBusquedas } from '../src/portal/avisame/avisos-de-busquedas';
import { MAXIMO_BUSQUEDAS } from '../src/portal/avisame/busquedas.service';
import type {
  BusquedaGuardadaDto,
  DemandaDto,
} from '../src/portal/avisame/dto';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe } from './helpers/escenario';
import { hoyDePrueba } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const RUTA = '/inquilino/busquedas';
const MINUTO = 60_000;
type Filtros = FiltrosPortal & Record<string, unknown>;

describe('«Avísame» (BK3 H6)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let persona: QuienBusca;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await prueba.app.get(AvisosDeBusquedas).alTerminar();
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    persona = await quienBusca(e);
  });

  const pedir = (filtros: Filtros, quien = persona) =>
    e.post(RUTA, { frecuencia: 'APENAS_SALGA', ...filtros }, quien.token);
  const guardar = async (filtros: Filtros, quien = persona) =>
    (await pedir(filtros, quien).expect(201)).body as BusquedaGuardadaDto;
  const cambiar = (id: string, cuerpo: object, quien = persona) =>
    e.patch(`${RUTA}/${id}`, cuerpo, quien.token);
  const listar = async (quien = persona) =>
    (await e.get(RUTA, quien.token).expect(200)).body as BusquedaGuardadaDto[];
  const alertas = (quien = persona) =>
    prueba.prisma.alerta.findMany({
      where: { inquilino_id: quien.id, tipo: 'BUSQUEDA_CON_ANUNCIOS' },
      orderBy: { creado_en: 'asc' },
    });
  /** Un anuncio que acaba de salir, escrito en la base: no avisa solo. */
  const nuevo = (
    datos: Partial<Prisma.AnuncioUncheckedCreateInput> = {},
    lugar?: Parameters<typeof unidadConFicha>[1],
  ): Promise<AnuncioDePrueba> =>
    unidadConFicha(e, lugar).then((unidad) =>
      anuncioPublicado(e, datos, unidad),
    );
  const avisar = ({ id }: AnuncioDePrueba, ahora?: Date) =>
    avisarNovedad(prueba.prisma, id, ahora);
  const terminar = () => prueba.app.get(AvisosDeBusquedas).alTerminar();

  const hoy = hoyDePrueba();
  /** A tal hora de Bogotá, `dias` después de hoy. */
  const alas = (hora: number, dias = 0) =>
    new Date(
      inicioDelDiaBogota(sumarDiasUTC(hoy, dias)).getTime() +
        hora * 60 * MINUTO,
    );

  describe('guardar, cambiar, apagar y borrar', () => {
    it('guarda los filtros y los devuelve; guardar otra vez lo mismo deja una sola', async () => {
      const una = await guardar({
        ciudad: 'Bogotá',
        zonas: ['Niza', ' niza ', 'Suba'],
        maximo_centavos: 200_000_000,
        mascotas: true,
      });
      expect(una).toMatchObject({
        filtros: {
          tipo: null,
          ciudad: 'Bogotá',
          zonas: ['Niza', 'Suba'],
          maximo_centavos: 200_000_000,
          mascotas: true,
          amoblado: null,
          habitaciones_minimas: null,
        },
        frecuencia: 'APENAS_SALGA',
        activa: true,
        avisados: [],
      });
      const otra = await guardar({
        ciudad: 'BOGOTA D.C.',
        zonas: ['suba', 'niza'],
        maximo_centavos: 200_000_000,
        mascotas: true,
        frecuencia: 'UNA_VEZ_AL_DIA',
      });
      expect(otra).toMatchObject({
        id: una.id,
        frecuencia: 'UNA_VEZ_AL_DIA',
        desde: una.desde,
      });
      expect(await listar()).toHaveLength(1);
    });

    it(`hasta ${MAXIMO_BUSQUEDAS}, aunque lleguen a la vez; borrar una deja guardar otra`, async () => {
      const varias = await Promise.all(
        Array.from({ length: MAXIMO_BUSQUEDAS + 3 }, (_, i) =>
          pedir({ habitaciones_minimas: i + 1 }),
        ),
      );
      expect(varias.map(({ status }) => status).sort()).toEqual([
        ...Array<number>(MAXIMO_BUSQUEDAS).fill(201),
        409,
        409,
        409,
      ]);
      expect(varias.find(({ status }) => status === 409)?.body).toMatchObject({
        codigo: 'MAXIMO_DE_BUSQUEDAS',
        detalles: { maximo: MAXIMO_BUSQUEDAS },
      });
      const [primera] = await listar();
      await e.eliminar(`${RUTA}/${primera.id}`, persona.token).expect(204);
      await guardar({ habitaciones_minimas: 15 });
      expect(await listar()).toHaveLength(MAXIMO_BUSQUEDAS);
    });

    it('al cambiar, null quita el filtro y sin el campo no cambia; solo cambiar lo que se busca o encenderla mueve «desde»', async () => {
      const { id, desde } = await guardar({
        ciudad: 'Bogotá',
        zonas: ['Suba'],
        amoblado: false,
        maximo_centavos: 200_000_000,
      });
      const cambiada = async (cuerpo: object) =>
        (await cambiar(id, cuerpo).expect(200)).body as BusquedaGuardadaDto;

      const igual = await cambiada({
        frecuencia: 'UNA_VEZ_AL_DIA',
        ciudad: 'bogota',
        activa: true,
      });
      expect(igual).toMatchObject({ desde, frecuencia: 'UNA_VEZ_AL_DIA' });
      const sinZonas = await cambiada({ zonas: null, amoblado: null });
      expect(sinZonas.filtros).toMatchObject({
        ciudad: 'bogota',
        zonas: [],
        amoblado: null,
        maximo_centavos: 200_000_000,
      });
      expect(sinZonas.desde > desde).toBe(true);
      const apagada = await cambiada({ activa: false });
      expect(apagada).toMatchObject({ activa: false, desde: sinZonas.desde });
      const encendida = await cambiada({ activa: true });
      expect(encendida.desde > apagada.desde).toBe(true);
    });

    it('lo que no sirve se rechaza diciendo por qué', async () => {
      const { id } = await guardar({ mascotas: true });
      for (const [cuerpo, codigo] of [
        [{ frecuencia: 'APENAS_SALGA' }, 'BUSQUEDA_SIN_FILTROS'],
        [{ mascotas: true }, 'VALIDACION'],
        [{ frecuencia: 'CADA_HORA', mascotas: true }, 'VALIDACION'],
        [
          { frecuencia: 'APENAS_SALGA', mascotas: true, hijos: 2 },
          'VALIDACION',
        ],
        [
          { frecuencia: 'APENAS_SALGA', zonas: ['Suba', 'Calle 5 # 3-21'] },
          'LUGAR_CON_DATOS',
        ],
        [
          { frecuencia: 'APENAS_SALGA', ciudad: 'Llama al 3001234567' },
          'LUGAR_CON_DATOS',
        ],
      ] as const) {
        const r = await e.post(RUTA, cuerpo, persona.token).expect(400);
        expect(r.body).toMatchObject({ codigo });
      }
      for (const [cuerpo, codigo] of [
        [{}, 'SIN_CAMPOS'],
        [{ mascotas: null }, 'BUSQUEDA_SIN_FILTROS'],
        [{ activa: null }, 'VALIDACION'],
        [{ frecuencia: null }, 'VALIDACION'],
      ] as const) {
        const r = await cambiar(id, cuerpo).expect(400);
        expect(r.body).toMatchObject({ codigo });
      }
    });

    it('cada quien ve y cambia solo las suyas: lo ajeno y lo inexistente dan el mismo 404', async () => {
      const { id } = await guardar({ mascotas: true });
      const otra = await quienBusca(e);
      expect(await listar(otra)).toEqual([]);
      const noEsta = '6d0a1f4e-3a52-4f8e-9f43-2f3f0a7f1c11';
      const respuestas = [
        await cambiar(id, { activa: false }, otra).expect(404),
        await cambiar(noEsta, { activa: false }, otra).expect(404),
        await e.eliminar(`${RUTA}/${id}`, otra.token).expect(404),
        await e.eliminar(`${RUTA}/${noEsta}`, otra.token).expect(404),
      ];
      expect(new Set(respuestas.map(({ text }) => text)).size).toBe(1);
      expect(await listar()).toHaveLength(1);
      await request(prueba.app.getHttpServer()).get(RUTA).expect(401);
      await e.get(RUTA).expect(401);
    });
  });

  describe('apenas salga', () => {
    it('guardar una búsqueda no avisa lo que ya estaba publicado, ni hoy ni con el aviso diario', async () => {
      const ya = await nuevo();
      await guardar({ ciudad: 'Bogotá' });
      expect(await avisar(ya)).toBe(0);
      expect(await avisarBusquedasDiarias(prueba.prisma, alas(1, 1))).toBe(0);
      expect(await alertas()).toEqual([]);
    });

    it('publicar por la app avisa a quien busca algo así, y solo a esa persona', async () => {
      const otra = await quienBusca(e);
      await guardar({ ciudad: 'bogota', zonas: ['niza'], mascotas: true });
      await guardar({ ciudad: 'Tunja' }, otra);
      const { ruta } = await unidadConFicha(e);
      const id = idDe(await e.post(`${ruta}/anuncio`).expect(201));
      await terminar();
      expect(await alertas()).toMatchObject([
        {
          anuncio_id: id,
          mensaje: 'Hay un lugar como el que buscas. Ábrelo para verlo.',
          contrato_id: null,
        },
      ]);
      expect(await alertas(otra)).toEqual([]);
      const [{ avisados }] = await listar();
      expect(avisados).toMatchObject([{ anuncio_id: id }]);
      // El código sirve para abrirlo.
      await e.get(`/portal/anuncios/${avisados[0].codigo}`).expect(200);

      // Pausarlo y activarlo no avisa dos veces.
      await e.post(`/anuncios/${id}/pausar`).expect(200);
      await e.post(`/anuncios/${id}/activar`).expect(200);
      await terminar();
      expect(await alertas()).toHaveLength(1);
    });

    it('bajar el precio avisa a quien antes no le alcanzaba', async () => {
      const anuncio = await nuevo();
      await guardar({ maximo_centavos: 150_000_000 });
      await e
        .patch(`${anuncio.ruta}/ficha`, { administracion_centavos: 10_000_000 })
        .expect(200);
      await terminar();
      expect(await alertas()).toMatchObject([{ anuncio_id: anuncio.id }]);
    });

    it('quien publica no espera: si el aviso falla o se demora, publicar responde igual', async () => {
      await guardar({ ciudad: 'Bogotá' });
      const { id } = await nuevo();
      let soltar = () => {};
      const trabado = new Promise<void>((resolver) => (soltar = resolver));
      const original = prueba.prisma.$transaction.bind(prueba.prisma) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      const espia = jest
        .spyOn(prueba.prisma, '$transaction')
        .mockImplementation(async (...args: unknown[]) => {
          await trabado;
          return original(...args);
        });
      await prueba.app.get(NovedadesDeAnuncio).hubo(id);
      expect(await alertas()).toEqual([]);
      soltar();
      espia.mockRestore();
      await terminar();
      expect(await alertas()).toHaveLength(1);
    });

    it('varias búsquedas que casan con el mismo anuncio dan un solo aviso, y quedan todas marcadas', async () => {
      await guardar({ ciudad: 'Bogotá' });
      await guardar({ zonas: ['Suba'] });
      await guardar({ mascotas: true, frecuencia: 'UNA_VEZ_AL_DIA' });
      const anuncio = await nuevo();
      expect(await avisar(anuncio)).toBe(1);
      expect((await listar()).map(({ avisados }) => avisados.length)).toEqual([
        1, 1, 1,
      ]);
      expect(await avisarBusquedasDiarias(prueba.prisma, alas(1, 1))).toBe(0);
      expect(await alertas()).toHaveLength(1);
    });

    it('dos corridas a la vez del mismo anuncio dan un solo aviso', async () => {
      await guardar({ ciudad: 'Bogotá' });
      const anuncio = await nuevo();
      const avisos = await Promise.all(
        Array.from({ length: 6 }, () => avisar(anuncio)),
      );
      expect(avisos.reduce((suma, n) => suma + n, 0)).toBe(1);
      expect(await alertas()).toHaveLength(1);
    });

    it('no avisa uno que no se ve, ni a una búsqueda apagada, ni a una cuenta cerrada, ni si hay un bloqueo', async () => {
      const [apagada, cerrada, bloqueada] = [
        await quienBusca(e),
        await quienBusca(e),
        await quienBusca(e),
      ];
      for (const quien of [persona, apagada, cerrada, bloqueada]) {
        await guardar({ ciudad: 'Bogotá' }, quien);
      }
      await cambiar((await listar(apagada))[0].id, { activa: false }, apagada);
      await prueba.prisma.inquilino.update({
        where: { id: cerrada.id },
        data: { baja_en: new Date() },
      });
      await prueba.prisma.bloqueo.create({
        data: {
          arrendador_id: e.arrendadorId,
          inquilino_id: bloqueada.id,
          bloqueado_por: 'INQUILINO',
        },
      });
      const oculto = await nuevo({ oculto_en: new Date() });
      expect(await avisar(oculto)).toBe(0);
      const visible = await nuevo();
      expect(await avisar(visible)).toBe(1);
      expect(await alertas()).toHaveLength(1);
      expect(await prueba.prisma.coincidenciaBusqueda.count()).toBe(1);
    });

    it('la alerta no trae nada del lugar ni de quien arrienda', async () => {
      await guardar({ ciudad: 'Bogotá' });
      await avisar(await nuevo());
      const { text } = await e
        .get('/inquilino/alertas', persona.token)
        .expect(200);
      expect(text).toContain('BUSQUEDA_CON_ANUNCIOS');
      expect(text).not.toMatch(/Niza|Suba|Bogot|Rosalba|Gertrudis|\$/);
    });
  });

  describe('el máximo del día', () => {
    it(`${MAXIMO_AVISOS_AL_DIA} al día, también con varios a la vez; lo demás sale al día siguiente en un solo aviso`, async () => {
      await guardar({ ciudad: 'Bogotá' });
      const anuncios: AnuncioDePrueba[] = [];
      for (let i = 0; i < MAXIMO_AVISOS_AL_DIA + 3; i += 1) {
        anuncios.push(await nuevo());
      }
      await Promise.all(anuncios.map((anuncio) => avisar(anuncio)));
      expect(await alertas()).toHaveLength(MAXIMO_AVISOS_AL_DIA);
      const [{ avisados }] = await listar();
      expect(avisados).toHaveLength(MAXIMO_AVISOS_AL_DIA);

      // Todavía hoy: ni reintentando, ni con el aviso diario.
      for (const anuncio of anuncios) expect(await avisar(anuncio)).toBe(0);
      expect(await avisarBusquedasDiarias(prueba.prisma)).toBe(0);

      expect(await avisarBusquedasDiarias(prueba.prisma, alas(0.1, 1))).toBe(1);
      expect((await alertas()).at(-1)).toMatchObject({
        mensaje: 'Hay 3 lugares como los que buscas. Míralos en tus búsquedas.',
        anuncio_id: null,
      });
      expect((await listar())[0].avisados).toHaveLength(
        MAXIMO_AVISOS_AL_DIA + 3,
      );
      expect(await avisarBusquedasDiarias(prueba.prisma, alas(5, 1))).toBe(0);
    });

    it('el día es el de Bogotá', async () => {
      await guardar({ ciudad: 'Bogotá' });
      const { id } = await prueba.prisma.busquedaGuardada.findFirstOrThrow();
      await prueba.prisma.busquedaGuardada.update({
        where: { id },
        data: { desde: alas(-48) },
      });
      const deAyer = Array.from({ length: MAXIMO_AVISOS_AL_DIA }, () =>
        alas(23.9, -1),
      );
      await prueba.prisma.alerta.createMany({
        data: deAyer.map((creado_en) => ({
          inquilino_id: persona.id,
          tipo: 'BUSQUEDA_CON_ANUNCIOS' as const,
          mensaje: 'x',
          creado_en,
        })),
      });
      const anuncio = await nuevo({ novedad_en: alas(23.8, -1) });
      expect(await avisar(anuncio, alas(23.95, -1))).toBe(0);
      expect(await avisar(anuncio, alas(0.05))).toBe(1);
    });
  });

  describe('una vez al día', () => {
    it('todo lo de ayer en un aviso por persona; lo de hoy espera, y correrlo otra vez o a la vez no repite', async () => {
      await guardar({ ciudad: 'Bogotá', frecuencia: 'UNA_VEZ_AL_DIA' });
      await guardar({ zonas: ['Suba'], frecuencia: 'UNA_VEZ_AL_DIA' });
      await nuevo();
      const dos = await nuevo();
      expect(await avisar(dos)).toBe(0);
      expect(await avisarBusquedasDiarias(prueba.prisma)).toBe(0);

      const mañana = alas(0.1, 1);
      const corridas = await Promise.all(
        Array.from({ length: 4 }, () =>
          avisarBusquedasDiarias(prueba.prisma, mañana),
        ),
      );
      expect(corridas.reduce((suma, n) => suma + n, 0)).toBe(1);
      expect(await alertas()).toMatchObject([
        {
          mensaje:
            'Hay 2 lugares como los que buscas. Míralos en tus búsquedas.',
          creado_en: mañana,
        },
      ]);
      expect(await avisarBusquedasDiarias(prueba.prisma, alas(9, 1))).toBe(0);
    });

    it('si con una persona falla, a las demás les llega', async () => {
      const otras = [await quienBusca(e), await quienBusca(e)];
      for (const quien of [persona, ...otras]) {
        await guardar(
          { ciudad: 'Bogotá', frecuencia: 'UNA_VEZ_AL_DIA' },
          quien,
        );
      }
      await nuevo();
      // Una alerta que la base rechaza, solo para esa persona.
      await prueba.prisma.$executeRawUnsafe(
        `ALTER TABLE "Alerta" ADD CONSTRAINT falla_de_prueba CHECK (inquilino_id IS DISTINCT FROM '${persona.id}')`,
      );
      try {
        expect(await avisarBusquedasDiarias(prueba.prisma, alas(0.1, 1))).toBe(
          2,
        );
      } finally {
        await prueba.prisma.$executeRawUnsafe(
          'ALTER TABLE "Alerta" DROP CONSTRAINT falla_de_prueba',
        );
      }
      for (const quien of otras) expect(await alertas(quien)).toHaveLength(1);
      expect(await alertas()).toEqual([]);
      // Y no quedó marcada como avisada: la próxima vez sí le llega.
      expect(await avisarBusquedasDiarias(prueba.prisma, alas(2, 1))).toBe(1);
      expect(await alertas()).toHaveLength(1);
    });
  });

  describe('cuántas personas buscan algo así', () => {
    const demanda = async (id: string) =>
      (await e.get(`/anuncios/${id}/demanda`).expect(200)).body as DemandaDto;

    it('cuenta personas, no búsquedas; con menos de 3 no dice cuántas', async () => {
      const { id } = await nuevo();
      const sinDatos = {
        sin_datos: true,
        personas: null,
        texto: 'Todavía no hay datos de cuántas personas buscan algo así.',
      };
      expect(await demanda(id)).toEqual(sinDatos);
      const gente = [persona, await quienBusca(e), await quienBusca(e)];
      await guardar({ ciudad: 'Bogotá' }, gente[0]);
      await guardar({ zonas: ['Suba'] }, gente[0]);
      await guardar({ zonas: ['Niza'] }, gente[0]);
      await guardar({ mascotas: true }, gente[1]);
      // A esta persona no le sirve: busca más barato.
      await guardar({ maximo_centavos: 90_000_000 }, gente[2]);
      expect(await demanda(id)).toEqual(sinDatos);
      await guardar({ maximo_centavos: 160_000_000 }, gente[2]);
      expect(await demanda(id)).toEqual({
        sin_datos: false,
        personas: 3,
        texto: '3 personas buscan algo así.',
      });
      await cambiar(
        (await listar(gente[1]))[0].id,
        { activa: false },
        gente[1],
      );
      expect(await demanda(id)).toEqual(sinDatos);
    });

    it('solo quien publicó, y sin decir si existe', async () => {
      const { id } = await nuevo();
      const otro = await Escenario.crear(prueba.app);
      const ajeno = await otro.get(`/anuncios/${id}/demanda`).expect(404);
      const inexistente = await otro
        .get('/anuncios/6d0a1f4e-3a52-4f8e-9f43-2f3f0a7f1c11/demanda')
        .expect(404);
      expect(ajeno.text).toBe(inexistente.text);
      await e.get(`/anuncios/${id}/demanda`, persona.token).expect(401);
    });
  });
});
