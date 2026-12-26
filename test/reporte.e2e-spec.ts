import type { MotivoReporteAnuncio } from '@prisma/client';
import request from 'supertest';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

const SECRETO = 'secreto-inventado-para-la-prueba';
const TEXTO = 'Me pidió un adelanto por Nequi para apartarlo';

interface EnRevision {
  total: number;
  reportes: {
    id: string;
    motivo: string;
    grave: boolean;
    texto: string | null;
    cuenta: object;
    anuncio: { id: string; explicacion: string | null; por_revisar: number };
  }[];
}
const cuerpo = <T>(r: { body: unknown }) => r.body as T;
const codigoDe = (r: { body: unknown }) => cuerpo<{ codigo: string }>(r).codigo;

describe('Reportar un anuncio (BK3 H3)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let anuncio: AnuncioDePrueba;

  beforeAll(async () => {
    process.env.TAREAS_SECRET = SECRETO;
    prueba = await levantarApp();
  });
  afterAll(async () => {
    delete process.env.TAREAS_SECRET;
    await prueba.cerrar();
  });
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    anuncio = await anuncioPublicado(e);
  });

  const reportar = (
    persona: QuienBusca,
    motivo: MotivoReporteAnuncio = 'PIDE_PLATA_ANTES',
    texto?: string,
    codigo = anuncio.codigo,
  ) =>
    e.post(
      `/portal/anuncios/${codigo}/reportar`,
      { motivo, texto },
      persona.token,
    );
  const personas = (cuantas: number, datos = {}) =>
    Promise.all(Array.from({ length: cuantas }, () => quienBusca(e, datos)));
  const reportan = async (
    cuantas: number,
    motivo: MotivoReporteAnuncio = 'PIDE_PLATA_ANTES',
  ) => {
    const quienes = await personas(cuantas);
    for (const persona of quienes) await reportar(persona, motivo).expect(201);
    return quienes;
  };
  const fila = () =>
    prueba.prisma.anuncio.findUniqueOrThrow({ where: { id: anuncio.id } });
  const oculto = async () => (await fila()).oculto_en !== null;
  const propio = async () => {
    const lista = cuerpo<
      { id: string; situacion: string; revision: unknown }[]
    >(await e.get('/anuncios').expect(200));
    return lista.find(({ id }) => id === anuncio.id)!;
  };
  const alertas = (tipo: 'ANUNCIO_EN_REVISION' | 'ANUNCIO_REVISADO') =>
    prueba.prisma.alerta.findMany({
      where: { arrendador_id: e.arrendadorId, tipo },
      orderBy: { creado_en: 'asc' },
    });
  /** Los del sistema: aquí nadie más decide. */
  const hechos = async () =>
    (
      await prueba.prisma.hecho.findMany({
        where: {
          actor: 'SISTEMA',
          tipo: {
            in: ['ANUNCIO_OCULTO', 'ANUNCIO_REVISADO', 'ANUNCIO_CERRADO'],
          },
        },
        orderBy: { secuencia: 'asc' },
      })
    ).map(({ tipo, despues }) => [tipo, despues]);
  const estados = async () =>
    Object.fromEntries(
      (await prueba.prisma.reporteAnuncio.findMany()).map((r) => [
        r.inquilino_id,
        r.estado,
      ]),
    );
  const explicar = (texto: string, token = e.token) =>
    e.post(`/anuncios/${anuncio.id}/explicacion`, { texto }, token);
  const interno = (secreto = SECRETO) => ({
    listar: (query = '') =>
      request(prueba.app.getHttpServer())
        .get(`/interno/reportes${query}`)
        .set('X-Tareas-Secret', secreto),
    resolver: (id: string, resultado: string, nota?: string) =>
      request(prueba.app.getHttpServer())
        .post(`/interno/reportes/${id}/resolver`)
        .set('X-Tareas-Secret', secreto)
        .send({ resultado, nota }),
  });
  const reporteDe = async ({ id }: QuienBusca) =>
    (
      await prueba.prisma.reporteAnuncio.findFirstOrThrow({
        where: { inquilino_id: id, anuncio_id: anuncio.id },
      })
    ).id;
  /** Con el anuncio bloqueado mientras llegan todas: así compiten de verdad al soltarlo. */
  const aLaVez = async <T>(peticiones: () => Promise<T>) => {
    let todas!: Promise<T>;
    await prueba.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncio.id}::uuid FOR UPDATE`;
      todas = peticiones();
      await new Promise((listo) => setTimeout(listo, 400));
    });
    return todas;
  };

  describe('cuándo se oculta solo', () => {
    it('dos reportes graves de cuentas distintas no ocultan nada; el tercero sí, una vez y con un aviso', async () => {
      await reportan(1, 'PIDE_PLATA_ANTES');
      await reportan(1, 'NO_EXISTE');
      expect(await oculto()).toBe(false);
      expect(await propio()).toMatchObject({
        situacion: 'VISIBLE',
        revision: null,
      });

      await reportan(1);
      expect(await propio()).toMatchObject({
        situacion: 'EN_REVISION',
        se_ve: false,
        revision: { explicacion: null, puede_explicar: true },
      });
      await reportan(2);
      expect(await hechos()).toEqual([
        ['ANUNCIO_OCULTO', { anuncio: anuncio.id }],
      ]);
      expect(await alertas('ANUNCIO_EN_REVISION')).toMatchObject([
        { anuncio_id: anuncio.id, contrato_id: null },
      ]);
    });

    it('tres de la misma persona cuentan como uno, aunque cambie el motivo o toque tres veces a la vez', async () => {
      const [una] = await personas(1);
      await reportar(una, 'PIDE_PLATA_ANTES').expect(201);
      await reportar(una, 'NO_EXISTE').expect(200);
      await reportar(una, 'PIDE_PLATA_ANTES').expect(200);
      const [otra] = await personas(1);
      const estados = await aLaVez(() =>
        Promise.all(
          [1, 2, 3].map(() => reportar(otra).then(({ status }) => status)),
        ),
      );
      expect(estados.sort()).toEqual([200, 200, 201]);
      expect(await prueba.prisma.reporteAnuncio.count()).toBe(2);
      expect(await oculto()).toBe(false);
    });

    it('sin correo comprobado no cuenta: tres así no ocultan, ni dos con uno así', async () => {
      for (const p of await personas(3, { correoComprobado: false })) {
        await reportar(p).expect(201);
      }
      await reportan(2);
      expect(await oculto()).toBe(false);
      await reportan(1);
      expect(await oculto()).toBe(true);
    });

    it('los motivos que no son graves no ocultan, sean cuantos sean', async () => {
      await reportan(2);
      await reportan(1, 'YA_SE_ARRENDO');
      await reportan(1, 'ME_TRATO_MAL');
      await reportan(1, 'OTRO');
      expect(await oculto()).toBe(false);
    });

    it('con tres reportes descartados, una cuenta deja de contar; con dos, no', async () => {
      const [tres, dos] = await personas(2);
      const descartados = async (persona: QuienBusca, cuantos: number) => {
        for (let i = 0; i < cuantos; i += 1) {
          const { id } = await anuncioPublicado(e);
          await prueba.prisma.reporteAnuncio.create({
            data: {
              anuncio_id: id,
              inquilino_id: persona.id,
              motivo: 'NO_EXISTE',
              estado: 'DESCARTADO',
              revisado_en: new Date(),
            },
          });
        }
      };
      await descartados(tres, 3);
      await descartados(dos, 2);
      await reportan(1);
      await reportar(dos).expect(201);
      // Se recibe igual: a esa persona no se le dice que no cuenta.
      await reportar(tres).expect(201);
      expect(await oculto()).toBe(false);
      await reportan(1);
      expect(await oculto()).toBe(true);
    });

    it('seis a la vez lo ocultan una sola vez y dan una sola alerta', async () => {
      const quienes = await personas(6);
      const llegaron = await aLaVez(() =>
        Promise.all(
          quienes.map((p) => reportar(p).then(({ status }) => status)),
        ),
      );
      expect(llegaron).toEqual([201, 201, 201, 201, 201, 201]);
      expect(await prueba.prisma.reporteAnuncio.count()).toBe(6);
      expect(await hechos()).toHaveLength(1);
      expect(await alertas('ANUNCIO_EN_REVISION')).toHaveLength(1);
    });

    it('uno ya cerrado se puede reportar, pero no se oculta ni avisa', async () => {
      await e.post(`/anuncios/${anuncio.id}/quitar`).expect(200);
      await reportan(3);
      expect(await oculto()).toBe(false);
      expect(await alertas('ANUNCIO_EN_REVISION')).toEqual([]);
    });
  });

  describe('quién puede y qué se responde', () => {
    it('la respuesta dice solo lo que se reportó, y queda unido a su conversación', async () => {
      const [persona] = await personas(1);
      const { id } = await prueba.prisma.conversacion.create({
        data: { anuncio_id: anuncio.id, inquilino_id: persona.id },
      });
      const r = await reportar(persona, 'OTRO', `  ${TEXTO}  `).expect(201);
      expect(r.body).toEqual({
        motivo: 'OTRO',
        texto: TEXTO,
        creado_en: expect.any(String) as string,
      });
      expect(
        await prueba.prisma.reporteAnuncio.findFirstOrThrow(),
      ).toMatchObject({ conversacion_id: id });
      // Sin texto conserva el que ya había escrito.
      const otra = await reportar(persona, 'NO_EXISTE').expect(200);
      expect(otra.body).toMatchObject({ motivo: 'NO_EXISTE', texto: TEXTO });
    });

    it('hace falta cuenta de quien busca; un código inventado es 404 y un motivo raro, 400', async () => {
      const [persona] = await personas(1);
      await request(prueba.app.getHttpServer())
        .post(`/portal/anuncios/${anuncio.codigo}/reportar`)
        .send({ motivo: 'OTRO' })
        .expect(401);
      await reportar({ ...persona, token: e.token }).expect(401);
      await reportar(persona, 'OTRO', undefined, 'INVENTAD').expect(404);
      await reportar(persona, 'OTRO', 'x'.repeat(501)).expect(400);
      const raro = await e
        .post(
          `/portal/anuncios/${anuncio.codigo}/reportar`,
          { motivo: 'NO_ME_GUSTA' },
          persona.token,
        )
        .expect(400);
      expect(codigoDe(raro)).toBe('VALIDACION');
    });

    it('quien publicó no ve quién, ni cuántos, ni qué escribieron', async () => {
      const quienes = await personas(3, { nombre: 'Hermenegildo Tibaduiza' });
      for (const p of quienes) await reportar(p, undefined, TEXTO).expect(201);
      const vistos = JSON.stringify([
        (await e.get('/anuncios').expect(200)).body,
        (await e.get(`${anuncio.ruta}/anuncio`).expect(200)).body,
        (await e.get('/alertas').expect(200)).body,
        await hechos(),
        await alertas('ANUNCIO_EN_REVISION'),
      ]);
      for (const secreto of [
        'Hermenegildo',
        TEXTO,
        'PIDE_PLATA_ANTES',
        ...quienes.flatMap(({ id, correo }) => [id, correo]),
      ]) {
        expect(vistos).not.toContain(secreto);
      }
      expect(Object.keys((await propio()).revision as object).sort()).toEqual([
        'desde',
        'explicacion',
        'puede_explicar',
      ]);
    });
  });

  describe('la explicación de quien publicó', () => {
    it('una sola vez, y solo mientras está en revisión', async () => {
      const antes = await explicar('Yo no pido plata').expect(409);
      expect(codigoDe(antes)).toBe('ANUNCIO_SIN_REVISION');
      await reportan(3);
      const estados = await aLaVez(() =>
        Promise.all(
          ['Primera', 'Segunda'].map((t) =>
            explicar(t).then(({ status }) => status),
          ),
        ),
      );
      expect(estados.sort()).toEqual([201, 409]);
      const otra = await explicar('Tercera').expect(409);
      expect(codigoDe(otra)).toBe('EXPLICACION_YA_ENVIADA');
      const { explicacion } = await fila();
      expect(['Primera', 'Segunda']).toContain(explicacion);
      expect((await propio()).revision).toMatchObject({
        explicacion,
        puede_explicar: false,
      });
    });

    it('la de otra persona es 404; vacía, 400; de uno cerrado, 409', async () => {
      await reportan(3);
      const otro = await Escenario.crear(prueba.app, 'Otra Persona');
      await explicar('Hola', otro.token).expect(404);
      await explicar('   ').expect(400);
      await e.post(`/anuncios/${anuncio.id}/quitar`).expect(200);
      expect(codigoDe(await explicar('Hola').expect(409))).toBe(
        'ANUNCIO_CERRADO',
      );
    });
  });

  describe('la revisión', () => {
    it('pide el secreto de las tareas', async () => {
      const [persona] = await reportan(1);
      const malo = interno('otro');
      await malo.listar().expect(401);
      await malo.resolver(await reporteDe(persona), 'DESCARTADO').expect(401);
      await request(prueba.app.getHttpServer())
        .get('/interno/reportes')
        .expect(401);
    });

    it('la lista trae lo que hace falta para decidir, sin decir quién reportó', async () => {
      const [suelto] = await reportan(1, 'ME_TRATO_MAL');
      const otroAnuncio = anuncio;
      anuncio = await anuncioPublicado(e);
      const quienes = await personas(3);
      for (const p of quienes) await reportar(p, undefined, TEXTO).expect(201);
      await explicar('Yo no pido plata').expect(201);
      const lista = cuerpo<EnRevision>(await interno().listar().expect(200));
      expect(lista.total).toBe(4);
      // Primero los que tienen un anuncio oculto.
      expect(lista.reportes.map(({ anuncio: a }) => a.id)).toEqual([
        anuncio.id,
        anuncio.id,
        anuncio.id,
        otroAnuncio.id,
      ]);
      expect(lista.reportes[0]).toMatchObject({
        motivo: 'PIDE_PLATA_ANTES',
        grave: true,
        texto: TEXTO,
        estado: 'POR_REVISAR',
        cuenta: {
          correo_comprobado: true,
          descartados: 0,
          cuenta_para_ocultar: true,
        },
        anuncio: {
          codigo: anuncio.codigo,
          situacion: 'EN_REVISION',
          explicacion: 'Yo no pido plata',
          por_revisar: 3,
          publico: {
            titulo: 'Apartamento de 2 habitaciones',
            fotos: [{ url: expect.stringContaining('https://') as string }],
          },
        },
      });
      const texto = JSON.stringify(lista);
      for (const { id, correo } of [suelto, ...quienes]) {
        expect(texto).not.toContain(id);
        expect(texto).not.toContain(correo);
      }
      const confirmados = await interno()
        .listar('?estado=CONFIRMADO')
        .expect(200);
      expect(confirmados.body).toEqual({ total: 0, reportes: [] });
      await interno().listar('?estado=RARO').expect(400);
    });

    it('DESCARTADO lo devuelve; los graves pendientes quedan descartados y no vuelven a contar', async () => {
      const queja = (await reportan(1, 'ME_TRATO_MAL'))[0];
      const graves = await reportan(3);
      await explicar('Yo no pido plata').expect(201);
      const r = await interno()
        .resolver(await reporteDe(graves[1]), 'DESCARTADO', 'Se habló con ella')
        .expect(200);
      expect(r.body).toEqual({
        estado: 'DESCARTADO',
        reportes_resueltos: 3,
        anuncio: { id: anuncio.id, situacion: 'VISIBLE' },
      });
      expect(await estados()).toEqual({
        [queja.id]: 'POR_REVISAR',
        ...Object.fromEntries(graves.map(({ id }) => [id, 'DESCARTADO'])),
      });
      expect(await propio()).toMatchObject({
        situacion: 'VISIBLE',
        se_ve: true,
        revision: null,
      });
      expect(await hechos()).toEqual([
        ['ANUNCIO_OCULTO', { anuncio: anuncio.id }],
        ['ANUNCIO_REVISADO', { anuncio: anuncio.id, resultado: 'VUELVE' }],
      ]);
      expect(await alertas('ANUNCIO_REVISADO')).toHaveLength(1);
      // Quien ya fue revisado no lo puede abrir otra vez.
      const otraVez = await reportar(graves[0], 'NO_EXISTE').expect(409);
      expect(codigoDe(otraVez)).toBe('REPORTE_YA_REVISADO');

      await reportan(2);
      expect(await oculto()).toBe(false);
      await reportan(1);
      // Es otra revisión: la puede explicar otra vez.
      expect((await propio()).revision).toMatchObject({
        explicacion: null,
        puede_explicar: true,
      });
    });

    it('descartar una queja que no es grave no devuelve el anuncio ni toca los graves', async () => {
      const [queja] = await reportan(1, 'ME_TRATO_MAL');
      await reportan(3);
      const r = await interno()
        .resolver(await reporteDe(queja), 'DESCARTADO')
        .expect(200);
      expect(r.body).toMatchObject({
        reportes_resueltos: 1,
        anuncio: { situacion: 'EN_REVISION' },
      });
      expect(await alertas('ANUNCIO_REVISADO')).toEqual([]);
    });

    it('si quienes reportaron cambian el motivo, descartar el que quede también lo devuelve', async () => {
      const graves = await reportan(3);
      for (const p of graves) await reportar(p, 'YA_SE_ARRENDO').expect(200);
      expect(await oculto()).toBe(true);
      const r = await interno()
        .resolver(await reporteDe(graves[0]), 'DESCARTADO')
        .expect(200);
      expect(r.body).toMatchObject({
        reportes_resueltos: 1,
        anuncio: { situacion: 'VISIBLE' },
      });
    });

    it('CONFIRMADO lo cierra con lo que tenga pendiente, y avisa', async () => {
      const [queja] = await reportan(1, 'ME_TRATO_MAL');
      const graves = await reportan(3);
      const [pregunta] = await personas(1);
      await prueba.prisma.conversacion.create({
        data: { anuncio_id: anuncio.id, inquilino_id: pregunta.id },
      });
      const r = await interno()
        .resolver(await reporteDe(graves[0]), 'CONFIRMADO')
        .expect(200);
      expect(r.body).toEqual({
        estado: 'CONFIRMADO',
        reportes_resueltos: 4,
        anuncio: { id: anuncio.id, situacion: 'CERRADO' },
      });
      expect(await fila()).toMatchObject({
        estado: 'CERRADO',
        motivo_cierre: 'REPORTES',
      });
      expect(await estados()).toEqual(
        Object.fromEntries(
          [queja, ...graves].map(({ id }) => [id, 'CONFIRMADO']),
        ),
      );
      expect(await hechos()).toEqual([
        ['ANUNCIO_OCULTO', { anuncio: anuncio.id }],
        ['ANUNCIO_REVISADO', { anuncio: anuncio.id, resultado: 'SE_CIERRA' }],
        ['ANUNCIO_CERRADO', { anuncio: anuncio.id, motivo: 'REPORTES' }],
      ]);
      expect(await alertas('ANUNCIO_REVISADO')).toHaveLength(1);
      expect(await prueba.prisma.conversacion.findFirstOrThrow()).toMatchObject(
        { estado: 'CERRADA' },
      );
    });

    it('uno que no estaba oculto: descartar no se le dice a quien publicó; confirmar lo cierra', async () => {
      const [a, b, c] = await reportan(2).then(async (dos) => [
        ...dos,
        ...(await reportan(1, 'YA_SE_ARRENDO')),
      ]);
      const r = await interno()
        .resolver(await reporteDe(a), 'DESCARTADO')
        .expect(200);
      // Cada uno se mira aparte: descartar este no dice nada del otro.
      expect(r.body).toMatchObject({
        reportes_resueltos: 1,
        anuncio: { situacion: 'VISIBLE' },
      });
      expect(await hechos()).toEqual([]);
      expect(await alertas('ANUNCIO_REVISADO')).toEqual([]);
      await interno()
        .resolver(await reporteDe(c), 'CONFIRMADO')
        .expect(200);
      expect(await fila()).toMatchObject({ motivo_cierre: 'REPORTES' });
      expect(await estados()).toEqual({
        [a.id]: 'DESCARTADO',
        [b.id]: 'CONFIRMADO',
        [c.id]: 'CONFIRMADO',
      });
      expect(await alertas('ANUNCIO_REVISADO')).toHaveLength(1);
    });

    it('dos personas que resuelven a la vez: gana una', async () => {
      const graves = await reportan(3);
      const id = await reporteDe(graves[0]);
      const respuestas = await aLaVez(() =>
        Promise.all(
          ['DESCARTADO', 'CONFIRMADO'].map((resultado) =>
            interno()
              .resolver(id, resultado)
              .then((r) => r),
          ),
        ),
      );
      expect(respuestas.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(codigoDe(respuestas.find(({ status }) => status === 409)!)).toBe(
        'REPORTE_YA_REVISADO',
      );
      expect(await alertas('ANUNCIO_REVISADO')).toHaveLength(1);
      await interno()
        .resolver('5f2c8f0e-3f8e-4b52-9a55-0d5a2c1b7e11', 'DESCARTADO')
        .expect(404);
      await interno().resolver(id, 'POR_REVISAR').expect(400);
    });

    it('quitarlo no salta la revisión: se puede publicar otra vez cuando termine, y se le dice', async () => {
      const graves = await reportan(3);
      await e.post(`/anuncios/${anuncio.id}/quitar`).expect(200);
      const publicar = () => e.post(`${anuncio.ruta}/anuncio`);
      expect(codigoDe(await publicar().expect(409))).toBe(
        'ANUNCIO_EN_REVISION',
      );
      const r = await interno()
        .resolver(await reporteDe(graves[0]), 'DESCARTADO')
        .expect(200);
      expect(r.body).toMatchObject({ anuncio: { situacion: 'CERRADO' } });
      const [aviso] = await alertas('ANUNCIO_REVISADO');
      expect(aviso.mensaje).toContain('Puedes publicar');
      // Ya lo había quitado: ni vuelve ni se cierra otra vez.
      expect((await hechos()).map(([tipo]) => tipo)).toEqual([
        'ANUNCIO_OCULTO',
      ]);
      await publicar().expect(201);
    });
  });

  it('con el portal apagado no se puede reportar ni explicar, pero lo pendiente se puede revisar', async () => {
    const [persona] = await reportan(1);
    const antes = process.env.PORTAL_ACTIVO;
    process.env.PORTAL_ACTIVO = 'no';
    try {
      await reportar(persona).expect(404);
      await explicar('Hola').expect(404);
      await interno().listar().expect(200);
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
  });
});
