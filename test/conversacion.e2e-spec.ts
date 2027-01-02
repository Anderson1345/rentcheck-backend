import { randomUUID } from 'crypto';
import { Client } from 'pg';
import request from 'supertest';
import { cerrarAnuncio } from '../src/anuncio/cerrar-anuncio';
import { elArrendador } from '../src/hecho/registrar-hecho';
import {
  type Conversacion,
  Conversando,
  type Mensaje,
  pregunta,
} from './conversacion.datos';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const NO_PUEDES = {
  statusCode: 409,
  codigo: 'NO_PUEDES_ESCRIBIR',
  mensaje: 'Ya no puedes escribir en esta conversación.',
  message: 'Ya no puedes escribir en esta conversación.',
};
const NO_DISPONIBLE = {
  statusCode: 404,
  codigo: 'NO_ENCONTRADO',
  mensaje: 'Ahora no está disponible.',
  message: 'Ahora no está disponible.',
};

describe('Conversaciones (BK3 H5)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  const preguntar = (
    { codigo }: AnuncioDePrueba,
    { token }: QuienBusca,
    cuerpo: object = pregunta(),
  ) => e.post(`/portal/anuncios/${codigo}/preguntar`, cuerpo, token);
  /** Conversaciones escritas directo en la base, cada una con su mensaje. */
  const sembrar = async (
    cuantas: number,
    { id }: QuienBusca,
    datos: (i: number) => object = () => ({}),
    lugar?: AnuncioDePrueba,
  ) => {
    const base = lugar ?? (await anuncioPublicado(e));
    for (let i = 0; i < cuantas; i += 1) {
      const anuncio = await prueba.prisma.anuncio.create({
        data: {
          unidad_id: base.unidadId,
          arrendador_id: e.arrendadorId,
          codigo: randomUUID().slice(0, 8).toUpperCase(),
          confirmado_en: new Date(),
          novedad_en: new Date(),
          estado: 'CERRADO',
          cerrado_en: new Date(),
          motivo_cierre: 'LO_QUITO',
        },
      });
      await prueba.prisma.conversacion.create({
        data: {
          anuncio_id: anuncio.id,
          inquilino_id: id,
          mensajes: { create: { autor: 'INQUILINO', texto: `Hola ${i}` } },
          ...datos(i),
        },
      });
    }
  };

  describe('preguntar', () => {
    let anuncio: AnuncioDePrueba;
    let persona: QuienBusca;
    beforeEach(async () => {
      anuncio = await anuncioPublicado(e);
      persona = await quienBusca(e);
    });

    it('abre la conversación, con su primer mensaje, un hecho y un aviso a quien arrienda', async () => {
      const c = await Conversando.crear(prueba, e, { anuncio, persona });
      expect(await c.ver('busca')).toMatchObject({
        estado: 'ABIERTA',
        sin_leer: 0,
        toca: 'ESPERAR',
        presentacion: {
          personas: 2,
          mascota: 'GATO',
          codeudor: 'LO_BUSCO',
          mudanza_desde: enDias(20),
        },
        anuncio: {
          codigo: anuncio.codigo,
          estado: 'VISIBLE',
          arrienda: 'Rosalba',
          total_centavos: 153_000_000,
          foto_url: expect.stringContaining('https://') as string,
        },
        mensajes: [{ mio: true, texto: 'Hola, ¿todavía está libre?' }],
        aviso_no_pagues: false,
        visita: null,
      });
      expect(await c.ver('arrienda')).toMatchObject({
        sin_leer: 1,
        toca: 'RESPONDER',
        anuncio: { id: anuncio.id, unidad_id: anuncio.unidadId },
        mensajes: [{ mio: false }],
      });
      expect(await c.hechos()).toEqual(['CONVERSACION_ABIERTA']);
      expect((await c.avisos('arrienda')).map(({ tipo }) => tipo)).toEqual([
        'CONVERSACION_NUEVA',
      ]);
      // El detalle público ya la conoce.
      const publico = await e.get(
        `/portal/anuncios/${anuncio.codigo}`,
        persona.token,
      );
      expect(publico.body).toMatchObject({
        contigo: { conversacion_id: c.id },
      });
    });

    it.each<[string, object]>([
      ['sin mensaje', { mensaje: '   ' }],
      ['mensaje muy largo', { mensaje: 'a'.repeat(1001) }],
      ['nadie va a vivir', { personas: 0 }],
      ['mascota inventada', { mascota: 'LORO' }],
      ['codeudor inventado', { codeudor: 'TAL_VEZ' }],
      ['ayer', { mudanza_desde: enDias(-1) }],
      ['en dos años', { mudanza_desde: enDias(730) }],
      ['no es una fecha', { mudanza_desde: 'pronto' }],
    ])('%s: 400', async (_, cambio) => {
      const r = await preguntar(anuncio, persona, {
        ...pregunta(),
        ...cambio,
      }).expect(400);
      expect(r.body).toMatchObject({ codigo: 'VALIDACION' });
      expect(await prueba.prisma.conversacion.count()).toBe(0);
    });

    describe('cuántas personas y qué mascota (BK4 J1)', () => {
      const CUANTAS = [
        'personas must not be greater than 20',
        'personas must not be less than 1',
        'personas must be an integer number',
      ];
      const CUAL =
        'mascota must be one of the following values: NO, GATO, PERRO, OTRA';
      it.each<[string, object, string[]]>([
        [
          'sin ninguna',
          { personas: undefined, mascota: undefined },
          [...CUANTAS, CUAL],
        ],
        ['sin personas', { personas: undefined }, CUANTAS],
        ['mascota en null', { mascota: null }, [CUAL]],
      ])(
        'en vivienda son obligatorias: %s, el 400 de siempre',
        async (_, cambio, detalles) => {
          const r = await preguntar(anuncio, persona, {
            ...pregunta(),
            ...cambio,
          }).expect(400);
          expect(r.body).toEqual({
            statusCode: 400,
            codigo: 'VALIDACION',
            mensaje: 'Los datos enviados no son válidos.',
            message: 'Los datos enviados no son válidos.',
            detalles,
          });
          expect(await prueba.prisma.conversacion.count()).toBe(0);
        },
      );

      it.each([
        ['un local', { tipo: 'LOCAL', uso_permitido: 'COMERCIAL' }],
        [
          'un parqueadero',
          { tipo: 'PARQUEADERO', uso_permitido: 'RESIDENCIAL' },
        ],
      ] as const)(
        'en %s no se piden y, si llegan, no se guardan',
        async (_, unidad) => {
          await prueba.prisma.unidad.update({
            where: { id: anuncio.unidadId },
            data: unidad,
          });
          const { personas, mascota, ...sinEllas } = pregunta();
          const otra = await quienBusca(e);
          const ids = [
            idDe(await preguntar(anuncio, persona, sinEllas).expect(201)),
            idDe(
              await preguntar(anuncio, otra, {
                ...sinEllas,
                personas,
                mascota,
              }).expect(201),
            ),
          ];
          expect(
            await prueba.prisma.conversacion.findMany({
              select: { personas: true, mascota: true },
            }),
          ).toEqual([
            { personas: null, mascota: null },
            { personas: null, mascota: null },
          ]);
          for (const [i, quien] of [persona, otra].entries()) {
            const nada = {
              presentacion: {
                personas: null,
                mascota: null,
                codeudor: 'LO_BUSCO',
                mudanza_desde: enDias(20),
              },
            };
            const suya = await e.get(
              `/inquilino/conversaciones/${ids[i]}`,
              quien.token,
            );
            expect(suya.body).toMatchObject(nada);
            const laVe = await e.get(`/conversaciones/${ids[i]}`).expect(200);
            expect(laVe.body).toMatchObject({ quien_busca: nada.presentacion });
          }
        },
      );
    });

    it('la misma clave devuelve la misma; con otro contenido, 422', async () => {
      const clave = randomUUID();
      const una = await preguntar(anuncio, persona)
        .set('Idempotency-Key', clave)
        .expect(201);
      const otra = await preguntar(anuncio, persona)
        .set('Idempotency-Key', clave)
        .expect(201);
      expect(otra.headers['idempotent-replayed']).toBe('true');
      expect(idDe(otra)).toBe(idDe(una));
      await preguntar(anuncio, persona, pregunta('Otra cosa'))
        .set('Idempotency-Key', clave)
        .expect(422);
      expect(await prueba.prisma.mensajeConversacion.count()).toBe(1);
    });

    it('otra vez por el mismo, también a la vez: queda una, y el 409 dice cuál', async () => {
      const r = await Promise.all(
        [1, 2, 3, 4].map(() => preguntar(anuncio, persona).then((x) => x)),
      );
      expect(r.map(({ status }) => status).sort()).toEqual([
        201, 409, 409, 409,
      ]);
      const id = idDe(r.find(({ status }) => status === 201)!);
      for (const { body } of r.filter(({ status }) => status === 409)) {
        expect(body).toMatchObject({
          codigo: 'YA_PREGUNTASTE',
          detalles: { conversacion_id: id, estado: 'ABIERTA' },
        });
      }
      await e
        .post(`/inquilino/conversaciones/${id}/cerrar`, {}, persona.token)
        .expect(200);
      const cerrada = await preguntar(anuncio, persona).expect(409);
      expect(cerrada.body).toMatchObject({
        codigo: 'YA_PREGUNTASTE',
        mensaje:
          'Ya preguntaste por este lugar y esa conversación está cerrada. Todavía puedes leerla.',
        detalles: { conversacion_id: id, estado: 'CERRADA' },
      });
      expect(await prueba.prisma.conversacion.count()).toBe(1);
    });

    it('uno que no se ve, uno inventado y el de una cuenta cerrada dan el mismo 404', async () => {
      const cuerpos = [
        (
          await e
            .post(
              '/portal/anuncios/ZZZZ9999/preguntar',
              pregunta(),
              persona.token,
            )
            .expect(404)
        ).body as unknown,
      ];
      for (const cambio of [
        { estado: 'PAUSADO' as const },
        { oculto_en: new Date() },
        { confirmado_en: new Date(Date.now() - 16 * 24 * 3_600_000) },
      ]) {
        const otro = await anuncioPublicado(e, cambio);
        cuerpos.push((await preguntar(otro, persona).expect(404)).body);
      }
      await prueba.prisma.arrendador.update({
        where: { id: e.arrendadorId },
        data: { baja_en: new Date() },
      });
      cuerpos.push((await preguntar(anuncio, persona).expect(404)).body);
      for (const cuerpo of cuerpos) expect(cuerpo).toEqual(NO_DISPONIBLE);
      expect(await prueba.prisma.conversacion.count()).toBe(0);
    });

    it('5 nuevas al día y 10 abiertas, también si llegan todas a la vez', async () => {
      const anuncios = [anuncio];
      while (anuncios.length < 7) anuncios.push(await anuncioPublicado(e));
      const r = await Promise.all(
        anuncios.map((cual) => preguntar(cual, persona).then((x) => x)),
      );
      expect(r.map(({ status }) => status).sort()).toEqual([
        201, 201, 201, 201, 201, 429, 429,
      ]);
      expect(r.find(({ status }) => status === 429)!.body).toMatchObject({
        codigo: 'MAXIMO_DE_PREGUNTAS_HOY',
        detalles: { maximo: 5 },
      });
      // Cerrarlas el mismo día no devuelve el cupo del día.
      await prueba.prisma.conversacion.updateMany({
        data: { estado: 'CERRADA', cerrada_en: new Date() },
      });
      const faltante = anuncios[r.findIndex(({ status }) => status === 429)];
      await preguntar(faltante, persona).expect(429);

      const otra = await quienBusca(e);
      const ayer = new Date(Date.now() - 25 * 3_600_000);
      await sembrar(9, otra, () => ({ creado_en: ayer }), anuncio);
      const dos = await Promise.all(
        [faltante, anuncio].map((cual) => preguntar(cual, otra).then((x) => x)),
      );
      expect(dos.map(({ status }) => status).sort()).toEqual([201, 429]);
      expect(dos.find(({ status }) => status === 429)!.body).toMatchObject({
        codigo: 'MAXIMO_DE_CONVERSACIONES',
        detalles: { maximo: 10 },
      });
    });

    it('cerrar el anuncio y preguntar a la vez nunca deja una abierta en un anuncio cerrado', async () => {
      for (let i = 0; i < 6; i += 1) {
        const cual = await anuncioPublicado(e);
        const personas = await Promise.all([quienBusca(e), quienBusca(e)]);
        const [cierre, ...preguntas] = await Promise.all([
          e.post(`/anuncios/${cual.id}/quitar`).then((x) => x.status),
          ...personas.map((p) => preguntar(cual, p).then((x) => x.status)),
        ]);
        expect(cierre).toBeLessThan(300);
        for (const status of preguntas) expect([201, 404]).toContain(status);
        expect(
          await prueba.prisma.conversacion.count({
            where: { anuncio_id: cual.id, estado: 'ABIERTA' },
          }),
        ).toBe(0);
      }
    });

    it('sin sesión o con la de quien arrienda, 401; con el portal apagado, 404', async () => {
      await request(prueba.app.getHttpServer())
        .post(`/portal/anuncios/${anuncio.codigo}/preguntar`)
        .send(pregunta())
        .expect(401);
      await e
        .post(`/portal/anuncios/${anuncio.codigo}/preguntar`, pregunta())
        .expect(401);
      const antes = process.env.PORTAL_ACTIVO;
      process.env.PORTAL_ACTIVO = 'no';
      try {
        await preguntar(anuncio, persona).expect(404);
        await e.get('/conversaciones').expect(404);
        await e.get('/inquilino/conversaciones', persona.token).expect(404);
      } finally {
        if (antes === undefined) delete process.env.PORTAL_ACTIVO;
        else process.env.PORTAL_ACTIVO = antes;
      }
    });
  });

  describe('escribir y leer', () => {
    let c: Conversando;
    beforeEach(async () => {
      c = await Conversando.crear(prueba, e);
    });

    it('doble toque en enviar deja un solo mensaje, también si llegan a la vez', async () => {
      const clave = randomUUID();
      const r = await Promise.all(
        [1, 2, 3].map(() =>
          c.escribir('arrienda', 'Sí, sigue libre', clave).then((x) => x),
        ),
      );
      for (const { status } of r) expect([201, 409]).toContain(status);
      const otra = await c
        .escribir('arrienda', 'Sí, sigue libre', clave)
        .expect(201);
      expect(otra.headers['idempotent-replayed']).toBe('true');
      const { mensajes } = await c.ver('busca');
      expect(mensajes.map(({ texto }) => texto)).toEqual([
        'Hola, ¿todavía está libre?',
        'Sí, sigue libre',
      ]);
      expect((otra.body as Mensaje).id).toBe(mensajes[1].id);
      await c.escribir('arrienda', 'Otra cosa', clave).expect(422);
      // La misma clave de la otra persona es otra clave.
      await c.escribir('busca', 'Sí, sigue libre', clave).expect(201);
    });

    it.each(['', '   ', '\0', 'a'.repeat(1001)])(
      'un mensaje vacío o muy largo es 400',
      async (texto) => {
        await c.escribir('busca', texto).expect(400);
      },
    );

    it('un aviso por conversación hasta que se lea, sin lo que dice el mensaje', async () => {
      const varios = (lado: 'arrienda' | 'busca') =>
        Promise.all(
          ['uno', 'dos', 'tres', 'cuatro'].map((texto) =>
            c.escribir(lado, `Secreto ${texto}`).expect(201),
          ),
        );
      await varios('busca');
      // Todavía no ha leído que preguntaron: con ese basta.
      expect(await c.avisos('arrienda', true)).toMatchObject([
        { tipo: 'CONVERSACION_NUEVA' },
      ]);
      const leida = await c.post('arrienda', '/leida').expect(200);
      expect(leida.body).toMatchObject({ sin_leer: 0 });
      expect(await c.avisos('arrienda', true)).toEqual([]);
      await varios('busca');
      const avisos = await c.avisos('arrienda', true);
      expect(avisos).toMatchObject([{ tipo: 'MENSAJE_NUEVO' }]);
      await varios('arrienda');
      const suyos = await c.avisos('busca');
      expect(suyos).toEqual([
        {
          tipo: 'MENSAJE_NUEVO',
          mensaje: 'Te respondieron por un lugar que te interesa.',
          leida: false,
        },
      ]);
      expect(JSON.stringify([...avisos, ...suyos])).not.toContain('Secreto');
    });

    it('leída hasta un mensaje: los de después siguen sin leer y el aviso también; nunca va hacia atrás', async () => {
      for (const texto of ['dos', 'tres']) {
        await c.escribir('busca', texto).expect(201);
      }
      const { mensajes, sin_leer } = await c.ver('arrienda');
      expect(sin_leer).toBe(3);
      const hasta = (i: number) =>
        c
          .post('arrienda', '/leida', { hasta: mensajes[i].id })
          .expect(200)
          .then(({ body }) => (body as Conversacion).sin_leer);
      expect(await hasta(1)).toBe(1);
      expect(await c.avisos('arrienda', true)).toHaveLength(1);
      expect(await hasta(0)).toBe(1);
      expect(await hasta(2)).toBe(0);
      expect(await c.avisos('arrienda', true)).toHaveLength(0);
      await c.post('arrienda', '/leida', { hasta: randomUUID() }).expect(400);
      // Mirarla no la marca.
      expect((await c.ver('busca')).sin_leer).toBe(0);
    });

    it('un mensaje que esperó mientras se marcaba leída sigue sin leer', async () => {
      let envio!: Promise<unknown>;
      await prueba.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Conversacion" WHERE id = ${c.id}::uuid FOR UPDATE`;
        envio = c
          .escribir('busca', 'Llegué tarde')
          .expect(201)
          .then((x) => x);
        await new Promise((listo) => setTimeout(listo, 300));
        await tx.conversacion.update({
          where: { id: c.id },
          data: { leida_arrendador_en: new Date() },
        });
      });
      await envio;
      expect((await c.ver('arrienda')).sin_leer).toBe(1);
    });

    it('pagina hacia atrás y trae solo lo nuevo; un cursor dañado o ajeno es 400', async () => {
      await prueba.prisma.mensajeConversacion.createMany({
        data: Array.from({ length: 69 }, (_, i) => ({
          conversacion_id: c.id,
          autor: 'ARRENDADOR' as const,
          texto: `m${i + 1}`,
        })),
      });
      const textos = ({ mensajes }: { mensajes: Mensaje[] }) =>
        mensajes.map(({ texto }) => texto);
      const uno = await c.ver('busca');
      expect(textos(uno)).toHaveLength(30);
      expect(textos(uno).at(-1)).toBe('m69');
      await c.escribir('arrienda', 'nuevo').expect(201);
      const dos = await c.ver('busca', `?cursor=${uno.siguiente_cursor}`);
      const tres = await c.ver('busca', `?cursor=${dos.siguiente_cursor}`);
      expect([...textos(tres), ...textos(dos), ...textos(uno)]).toEqual([
        'Hola, ¿todavía está libre?',
        ...Array.from({ length: 69 }, (_, i) => `m${i + 1}`),
      ]);
      expect(tres.siguiente_cursor).toBeNull();
      const ultimo = uno.mensajes.at(-1)!.id;
      const nuevos = await c.ver('busca', `?despues_de=${ultimo}`);
      expect(textos(nuevos)).toEqual(['nuevo']);
      expect(nuevos.hay_mas_nuevos).toBe(false);
      await prueba.prisma.mensajeConversacion.createMany({
        data: Array.from({ length: 120 }, () => ({
          conversacion_id: c.id,
          autor: 'ARRENDADOR' as const,
          texto: 'x',
        })),
      });
      const muchos = await c.ver('busca', `?despues_de=${ultimo}`);
      expect(muchos.mensajes).toHaveLength(100);
      expect(muchos.mensajes[0].texto).toBe('nuevo');
      expect(muchos.hay_mas_nuevos).toBe(true);

      const ajeno = await Conversando.crear(prueba, e);
      const [{ id: mensajeAjeno }] = (await ajeno.ver('busca')).mensajes;
      for (const query of [
        '?cursor=no-es',
        `?cursor=${randomUUID()}`,
        `?cursor=${mensajeAjeno}`,
        `?despues_de=${mensajeAjeno}`,
        '?despues_de=',
      ]) {
        const r = await e
          .get(c.ruta('busca', query), c.persona.token)
          .expect(400);
        expect(r.body).toMatchObject({ codigo: 'CURSOR_INVALIDO' });
      }
      await e
        .get(
          c.ruta('busca', `?cursor=${ultimo}&despues_de=${ultimo}`),
          c.persona.token,
        )
        .expect(400);
    });

    it('avisa «no pagues» si alguno habló de pagar antes, aunque ya no esté en la página, y no con contrato', async () => {
      await c.escribir('busca', '¿Cómo se paga el arriendo?').expect(201);
      expect((await c.ver('busca')).aviso_no_pagues).toBe(false);
      await c.escribir('arrienda', 'Para separarlo me consignas').expect(201);
      await prueba.prisma.mensajeConversacion.createMany({
        data: Array.from({ length: 40 }, () => ({
          conversacion_id: c.id,
          autor: 'INQUILINO' as const,
          texto: 'ok',
        })),
      });
      expect((await c.ver('busca')).aviso_no_pagues).toBe(true);
      expect((await c.ver('arrienda')).aviso_no_pagues).toBe(true);
      const { id } = await e.contrato();
      await prueba.prisma.conversacion.update({
        where: { id: c.id },
        data: { contrato_id: id },
      });
      expect((await c.ver('busca')).aviso_no_pagues).toBe(false);
    });
  });

  describe('de quién es', () => {
    it('lo ajeno, lo inexistente y lo del otro lado dan el mismo 404 en todas las rutas', async () => {
      const c = await Conversando.crear(prueba, e);
      const visita = await c.propuesta();
      const vecino = await Escenario.crear(prueba.app, 'Otra Persona');
      const curiosa = await quienBusca(e);
      const rutas = (base: string, id: string): [string, object?][] => [
        [`${base}/${id}`],
        [`${base}/${id}/mensajes`, { texto: 'Hola' }],
        [`${base}/${id}/leida`, {}],
        [`${base}/${id}/whatsapp`, {}],
        [`${base}/${id}/cerrar`, {}],
        [`${base}/${id}/visitas/${visita.id}/cancelar`, {}],
        ...(base === '/conversaciones'
          ? ([
              [
                `${base}/${id}/visitas`,
                { horarios: [visita.horarios[0]], recibe: 'Yo' },
              ],
              [`${base}/${id}/visitas/${visita.id}/no-vino`, {}],
            ] as [string, object][])
          : ([
              [
                `${base}/${id}/visitas/${visita.id}/escoger`,
                { horario: visita.horarios[0] },
              ],
              [`${base}/${id}/visitas/${visita.id}/ninguno-sirve`, {}],
            ] as [string, object][])),
      ];
      const foto = () =>
        prueba.prisma.conversacion.findMany({
          include: { mensajes: true, visitas: true },
        });
      const antes = await foto();
      const cuerpos: unknown[] = [];
      for (const [base, token] of [
        ['/conversaciones', vecino.token],
        ['/inquilino/conversaciones', curiosa.token],
      ] as const) {
        for (const id of [c.id, randomUUID()]) {
          for (const [ruta, cuerpo] of rutas(base, id)) {
            const r = await (cuerpo
              ? e.post(ruta, cuerpo, token)
              : e.get(ruta, token));
            expect([ruta, r.status]).toEqual([ruta, 404]);
            cuerpos.push(r.body);
          }
        }
      }
      for (const cuerpo of cuerpos) expect(cuerpo).toEqual(cuerpos[0]);
      expect(await foto()).toEqual(antes);
      // Con el rol cambiado, ni con la conversación propia.
      await e.get(c.ruta('arrienda'), c.persona.token).expect(401);
      await e.get(c.ruta('busca')).expect(401);
      await e.get('/conversaciones/no-es-un-id').expect(404);
      // La visita de otra conversación propia tampoco.
      const otra = await Conversando.crear(prueba, e, { persona: c.persona });
      await otra.cancelar('busca', visita).expect(404);
      const lista = await e.get('/conversaciones', vecino.token).expect(200);
      expect(lista.body).toEqual({ items: [], siguiente_cursor: null });
    });
  });

  describe('bloqueos', () => {
    it.each(['arrienda', 'busca'] as const)(
      'si bloquea %s, ninguno puede escribir; quien fue bloqueado lo ve todo igual',
      async (quien) => {
        const otro = quien === 'arrienda' ? 'busca' : 'arrienda';
        const c = await Conversando.crear(prueba, e);
        await c.escribir('arrienda', 'Sí').expect(201);
        const visita = await c.propuesta();
        const lista = otro === 'busca' ? '/inquilino' : '';
        const loQueVe = async () => [
          await c.ver(otro),
          (await e.get(`${lista}/conversaciones`, c.token(otro)))
            .body as object,
          await c.avisos(otro),
        ];
        const antes = await loQueVe();
        await c.post(quien, '/bloqueo').expect(200);
        // Las fotos firmadas se recuerdan: todo es idéntico, hasta la dirección de la foto.
        expect(await loQueVe()).toEqual(antes);
        expect(await c.ver(quien)).toMatchObject({
          la_bloqueaste: true,
          toca: 'NADA',
        });

        const intentos = [
          () => c.escribir(quien, 'Hola'),
          () => c.escribir(otro, 'Hola'),
          () => c.post(otro, '/whatsapp'),
          () => c.proponer(),
          () => c.escoger(visita),
          () => c.post('busca', `/visitas/${visita.id}/ninguno-sirve`),
        ];
        for (const intento of intentos) {
          expect((await intento().expect(409)).body).toEqual(NO_PUEDES);
        }
        expect(await loQueVe()).toEqual(antes);
        expect(await prueba.prisma.mensajeConversacion.count()).toBe(2);

        // Una cerrada responde exactamente lo mismo.
        const cerrada = await Conversando.crear(prueba, e);
        await cerrada.post('busca', '/cerrar').expect(200);
        const r = await cerrada.escribir(otro, 'Hola').expect(409);
        expect(r.body).toEqual(NO_PUEDES);

        await e.eliminar(c.ruta(quien, '/bloqueo'), c.token(quien)).expect(200);
        await c.escribir(otro, 'Hola').expect(201);
      },
    );

    it('preguntar por otro anuncio de quien te bloqueó es como si no estuviera; si lo pusiste tú, se te dice', async () => {
      const c = await Conversando.crear(prueba, e);
      const otro = await anuncioPublicado(e);
      await c.post('arrienda', '/bloqueo').expect(200);
      const r = await preguntar(otro, c.persona).expect(404);
      expect(r.body).toEqual(NO_DISPONIBLE);
      await c.post('busca', '/bloqueo').expect(200);
      const suyo = await preguntar(otro, c.persona).expect(409);
      expect(suyo.body).toMatchObject({ codigo: 'LA_BLOQUEASTE' });
      expect(await prueba.prisma.conversacion.count()).toBe(1);
    });

    it('bloquear y escribir a la vez: después del bloqueo no entra ninguno', async () => {
      const c = await Conversando.crear(prueba, e);
      const resultados = await Promise.all([
        c.post('arrienda', '/bloqueo').then(({ status }) => status),
        ...Array.from({ length: 6 }, (_, i) =>
          c.escribir('busca', `m${i}`).then(({ status }) => status),
        ),
      ]);
      expect(resultados[0]).toBe(200);
      const entraron = resultados.filter((status) => status === 201).length;
      expect(await prueba.prisma.mensajeConversacion.count()).toBe(
        1 + entraron,
      );
      const { creado_en } = await prueba.prisma.bloqueo.findFirstOrThrow();
      expect(
        await prueba.prisma.mensajeConversacion.count({
          where: { creado_en: { gt: new Date(creado_en.getTime() + 1) } },
        }),
      ).toBe(0);
    });
  });

  describe('cerrar', () => {
    it.each([
      ['arrienda', 'busca', 'LA_CERRO_QUIEN_ARRIENDA'],
      ['busca', 'arrienda', 'LA_CERRO_QUIEN_BUSCA'],
    ] as const)(
      'la cierra %s: se lee, no se escribe, se cancela la visita y se avisa una vez a %s',
      async (quien, otro, motivo) => {
        const c = await Conversando.crear(prueba, e);
        await c.confirmada();
        await c.post(otro, '/leida').expect(200);
        const estados = await Promise.all(
          [1, 2, 3].map(() => c.post(quien, '/cerrar').then((x) => x.status)),
        );
        expect(estados).toEqual([200, 200, 200]);
        expect(await c.ver(otro)).toMatchObject({
          estado: 'CERRADA',
          motivo_cierre: motivo,
          toca: 'NADA',
          visita: { estado: 'CANCELADA', cancelada_por_ti: false },
        });
        expect((await c.ver(quien)).visita?.cancelada_por_ti).toBe(true);
        const r = await c.escribir(quien, 'Hola').expect(409);
        expect(r.body).toEqual(NO_PUEDES);
        expect(await c.hechos()).toEqual([
          'CONVERSACION_ABIERTA',
          'VISITA_PROPUESTA',
          'VISITA_CAMBIO_ESTADO:CONFIRMADA',
          'CONVERSACION_CERRADA',
          'VISITA_CAMBIO_ESTADO:CANCELADA',
        ]);
        const avisos = await c.avisos(otro, true);
        expect(avisos).toMatchObject([{ tipo: 'CONVERSACION_CERRADA' }]);
        expect(avisos[0].mensaje).toContain('la visita quedó cancelada');
      },
    );

    it('la que cerró el anuncio se lee igual y dice que ya se arrendó', async () => {
      const c = await Conversando.crear(prueba, e);
      await prueba.prisma.$transaction((tx) =>
        cerrarAnuncio(tx, c.anuncio.id, {
          motivo: 'SE_ARRENDO',
          quien: elArrendador(e.arrendadorId),
        }),
      );
      expect(await c.ver('busca')).toMatchObject({
        estado: 'CERRADA',
        motivo_cierre: 'SE_ARRENDO',
        anuncio: {
          estado: 'YA_SE_ARRENDO',
          aviso: 'Ya se arrendó',
          foto_url: null,
          total_centavos: null,
        },
      });
    });
  });

  describe('las listas', () => {
    const lista = async (ruta: string, token = e.token) =>
      (await e.get(ruta, token).expect(200)).body as {
        items: Conversacion[];
        siguiente_cursor: string | null;
      };

    it('quien arrienda: por anuncio y por orden de llegada, no por quién escribió de último', async () => {
      const viejo = await anuncioPublicado(e);
      const nuevo = await anuncioPublicado(e);
      const [a, b, c, d] = [
        await Conversando.crear(prueba, e, { anuncio: nuevo }),
        await Conversando.crear(prueba, e, { anuncio: viejo }),
        await Conversando.crear(prueba, e, { anuncio: nuevo }),
        await Conversando.crear(prueba, e, { anuncio: viejo }),
      ];
      await c.escribir('busca', 'Soy la de último').expect(201);
      const ids = ({ items }: { items: Conversacion[] }) =>
        items.map(({ id }) => id);
      const todas = await lista('/conversaciones');
      expect(ids(todas)).toEqual([a.id, c.id, b.id, d.id]);
      expect(todas.items[1]).toMatchObject({
        sin_leer: 2,
        toca: 'RESPONDER',
        ultimo_mensaje: { texto: 'Soy la de último', mio: false },
      });
      expect(
        ids(await lista(`/conversaciones?anuncio_id=${viejo.id}`)),
      ).toEqual([b.id, d.id]);
      await b.post('busca', '/cerrar').expect(200);
      expect(ids(await lista('/conversaciones?estado=CERRADA'))).toEqual([
        b.id,
      ]);
      expect(ids(await lista(`/conversaciones?cursor=${c.id}`))).toEqual([
        b.id,
        d.id,
      ]);
      expect(ids(await lista(`/conversaciones?cursor=${b.id}`))).toEqual([
        d.id,
      ]);
    });

    it('quien busca: la del último mensaje, primero', async () => {
      const persona = await quienBusca(e);
      const a = await Conversando.crear(prueba, e, { persona });
      const b = await Conversando.crear(prueba, e, { persona });
      await a.escribir('arrienda', 'Hola').expect(201);
      const { items } = await lista('/inquilino/conversaciones', persona.token);
      expect(items.map(({ id }) => id)).toEqual([a.id, b.id]);
      expect(items[0]).toMatchObject({ sin_leer: 1, toca: 'RESPONDER' });
    });

    it('de a 30, sin repetir ni saltarse ninguna; un cursor dañado o ajeno es 400', async () => {
      const persona = await quienBusca(e);
      await sembrar(65, persona, () => ({
        estado: 'CERRADA',
        cerrada_en: new Date(),
      }));
      const vecino = await Escenario.crear(prueba.app, 'Otra Persona');
      for (const [ruta, token] of [
        ['/conversaciones', e.token],
        ['/inquilino/conversaciones', persona.token],
      ] as const) {
        const vistas: string[] = [];
        const tamanos: number[] = [];
        let cursor: string | null = null;
        do {
          const pagina = await lista(
            cursor ? `${ruta}?cursor=${cursor}` : ruta,
            token,
          );
          tamanos.push(pagina.items.length);
          vistas.push(...pagina.items.map(({ id }) => id));
          cursor = pagina.siguiente_cursor;
        } while (cursor);
        expect(tamanos).toEqual([30, 30, 5]);
        expect(new Set(vistas).size).toBe(65);
        for (const malo of ['nada', randomUUID()]) {
          const r = await e.get(`${ruta}?cursor=${malo}`, token).expect(400);
          expect(r.body).toMatchObject({ codigo: 'CURSOR_INVALIDO' });
        }
        if (token === e.token) {
          await e.get(`${ruta}?cursor=${vistas[0]}`, vecino.token).expect(400);
        }
      }
    });

    it('las mismas consultas con 2 conversaciones que con 20, y con 2 mensajes que con 200', async () => {
      const persona = await quienBusca(e);
      const c = await Conversando.crear(prueba, e, { persona });
      await c.confirmada();
      const otra = await Conversando.crear(prueba, e, { persona });
      await otra.confirmada();
      const espia = jest.spyOn(Client.prototype, 'query');
      try {
        const contar = async (ruta: string, token: string) => {
          espia.mockClear();
          await e.get(ruta, token).expect(200);
          return espia.mock.calls.length;
        };
        const medir = async () => [
          await contar('/conversaciones', e.token),
          await contar('/inquilino/conversaciones', persona.token),
          await contar(c.ruta('arrienda'), e.token),
          await contar(c.ruta('busca'), persona.token),
        ];
        await medir();
        const pocas = await medir();
        await sembrar(18, persona, () => ({
          visitas: {
            create: {
              estado: 'CONFIRMADA',
              horarios: [new Date()],
              escogido: new Date(),
            },
          },
        }));
        await prueba.prisma.mensajeConversacion.createMany({
          data: Array.from({ length: 200 }, () => ({
            conversacion_id: c.id,
            autor: 'INQUILINO' as const,
            texto: 'Hola',
          })),
        });
        expect((await lista('/conversaciones')).items).toHaveLength(20);
        expect(await medir()).toEqual(pocas);
      } finally {
        espia.mockRestore();
      }
    });
  });
});

describe('Límite para escribir (BK3 H5)', () => {
  it('30 mensajes por minuto', async () => {
    jest.restoreAllMocks();
    const prueba = await levantarApp({ conLimite: true });
    try {
      const estados: number[] = [];
      for (let i = 0; i <= 30; i += 1) {
        const { status } = await request(prueba.app.getHttpServer()).post(
          `/conversaciones/${randomUUID()}/mensajes`,
        );
        estados.push(status);
      }
      expect(estados.indexOf(429)).toBe(30);
    } finally {
      await prueba.cerrar();
    }
  });
});
