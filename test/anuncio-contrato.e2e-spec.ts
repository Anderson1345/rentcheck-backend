import { SELECT_LUGAR, visibilidadDe } from '../src/anuncio/visibilidad';
import { Conversando, enHoras, pregunta } from './conversacion.datos';
import { enFila, esperandoBloqueo } from './conversacion-contrato.datos';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { contratoValido } from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

type Json = Record<string, unknown>;
const cuerpo = <T = Json>(r: { body: unknown }) => r.body as T;

/**
 * Los lugares donde nace un `Contrato`: `POST /contratos`, `POST /contratos/existente` y la invitación de «Mi arriendo» que
 * quien vive ahí acepta. `src/contrato/cerrar-al-crear.spec.ts` falla si aparece otro.
 */
describe('Todo contrato nuevo cierra el anuncio de su unidad (BK3 H7)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let cedula = 70_000_000;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  const nuevo = (unidadId: string, datos: Json = {}) =>
    e.post(
      '/contratos',
      contratoValido(unidadId, '', {
        inquilino_id: undefined,
        inquilino_nuevo: {
          nombre: 'Fermin Zubizarreta',
          cedula: String((cedula += 1)),
          telefono: '3114567890',
        },
        ...datos,
      }),
    );
  const existente = (unidadId: string) =>
    e.existente({ lugar_nuevo: undefined, unidad_id: unidadId });

  /** Quien vive ahí invita y quien arrienda dice en cuál de sus unidades es. */
  async function invitacionTomada(unidadId: string) {
    const { token: yo } = await quienBusca(e, { nombre: 'Leocadia Buitrago' });
    const ruta = '/inquilino/mi-arriendo';
    const id = idDe(
      await e
        .post(
          ruta,
          {
            lugar: 'Mi apartamento',
            valor_centavos: 1_000_000,
            dia_pago: 5,
            desde: primerDiaDelMes(-1).slice(0, 7),
          },
          yo,
        )
        .expect(201),
    );
    const { id: invitacion, url } = cuerpo<{ id: string; url: string }>(
      await e
        .post(
          `${ruta}/${id}/invitaciones`,
          { con_fotos: false, con_danos: false },
          yo,
        )
        .expect(201),
    );
    await e
      .post(`/invitaciones-arriendo/${invitacion}/tomar`, {
        ...e.cuerpoExistente({ lugar_nuevo: undefined, unidad_id: unidadId }),
        codigo: url.split('/i/')[1],
        pagos_recibidos: [],
      })
      .expect(200);
    const donde = `${ruta}/${id}/invitaciones/${invitacion}`;
    const { propuesta } = cuerpo<{ propuesta: { huella: string } }>(
      await e.get(donde, yo).expect(200),
    );
    return (respuesta: 'ES_QUIEN_ME_ARRIENDA' | 'NO_ES') =>
      e.post(`${donde}/respuesta`, { respuesta, huella: propuesta.huella }, yo);
  }

  const anuncioDe = (id: string) =>
    prueba.prisma.anuncio.findUniqueOrThrow({ where: { id } });
  const avisosDe = (persona: QuienBusca) =>
    prueba.prisma.alerta.findMany({
      where: { inquilino_id: persona.id },
      select: { tipo: true, mensaje: true },
    });

  /** Dos personas preguntaron; una tiene una visita confirmada y la otra, propuesta. */
  async function conPreguntas() {
    const anuncio = await anuncioPublicado(e);
    const a = await Conversando.crear(prueba, e, { anuncio });
    const b = await Conversando.crear(prueba, e, { anuncio });
    await a.confirmada([enHoras(24)]);
    await b.propuesta([enHoras(24)]);
    await prueba.prisma.alerta.deleteMany({});
    return { anuncio, a, b };
  }

  async function exigirCerrado(
    { anuncio, a, b }: Awaited<ReturnType<typeof conPreguntas>>,
    unidadId = anuncio.unidadId,
  ) {
    const [contrato, ...mas] = await prueba.prisma.contrato.findMany({
      where: { unidad_id: unidadId },
    });
    expect(mas).toEqual([]);
    expect(await anuncioDe(anuncio.id)).toMatchObject({
      estado: 'CERRADO',
      motivo_cierre: 'SE_ARRENDO',
      contrato_id: contrato.id,
    });
    for (const c of [a, b]) {
      expect(await c.ver('busca')).toMatchObject({
        estado: 'CERRADA',
        motivo_cierre: 'SE_ARRENDO',
        toca: 'NADA',
        contrato: null,
        visita: { estado: 'CANCELADA', lugar: null },
        anuncio: { estado: 'YA_SE_ARRENDO', aviso: 'Ya se arrendó' },
      });
      expect(await avisosDe(c.persona)).toEqual([
        {
          tipo: 'ANUNCIO_ARRENDADO',
          mensaje: expect.stringContaining('Ya se arrendó') as string,
        },
      ]);
    }
  }

  it('uno nuevo', async () => {
    const todo = await conPreguntas();
    await nuevo(todo.anuncio.unidadId).expect(201);
    await exigirCerrado(todo);
  });

  it('uno nuevo que empieza más adelante, con el anuncio en pausa', async () => {
    const todo = await conPreguntas();
    await e.post(`/anuncios/${todo.anuncio.id}/pausar`).expect(200);
    const r = await nuevo(todo.anuncio.unidadId, {
      fecha_inicio: enDias(10),
      fecha_fin: enDias(375),
    }).expect(201);
    expect(cuerpo(r).estado).toBe('PROGRAMADO');
    await exigirCerrado(todo);
  });

  it('uno que ya existía', async () => {
    const todo = await conPreguntas();
    await existente(todo.anuncio.unidadId).expect(201);
    await exigirCerrado(todo);
  });

  it('una invitación aceptada; tomarla o decir que no es no cierra nada', async () => {
    const todo = await conPreguntas();
    const abierto = async () => {
      expect(await anuncioDe(todo.anuncio.id)).toMatchObject({
        estado: 'PUBLICADO',
        cerrado_en: null,
      });
      expect(await avisosDe(todo.a.persona)).toEqual([]);
      expect((await todo.a.ver('busca')).visita!.estado).toBe('CONFIRMADA');
    };
    const noEs = await invitacionTomada(todo.anuncio.unidadId);
    await abierto();
    await noEs('NO_ES').expect(200);
    await abierto();
    const si = await invitacionTomada(todo.anuncio.unidadId);
    await abierto();
    await si('ES_QUIEN_ME_ARRIENDA').expect(200);
    await exigirCerrado(todo);
  });

  it('un contrato que no se pudo crear no cierra nada, y el de otra unidad tampoco', async () => {
    const { anuncio, a } = await conPreguntas();
    await nuevo(anuncio.unidadId, {
      tipo_plantilla: 'LOCAL_COMERCIAL',
    }).expect(400);
    await e.contrato();
    await e.existente().expect(201);
    expect((await anuncioDe(anuncio.id)).estado).toBe('PUBLICADO');
    expect((await a.ver('busca')).estado).toBe('ABIERTA');
  });

  it('con el portal apagado también se cierra', async () => {
    const todo = await conPreguntas();
    const antes = process.env.PORTAL_ACTIVO;
    process.env.PORTAL_ACTIVO = 'no';
    try {
      await nuevo(todo.anuncio.unidadId).expect(201);
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
    await exigirCerrado(todo);
  });

  it('si se cancela antes de empezar, el anuncio no revive: se publica otro', async () => {
    const { anuncio } = await conPreguntas();
    const contrato = idDe(
      await nuevo(anuncio.unidadId, {
        fecha_inicio: enDias(10),
        fecha_fin: enDias(375),
      }).expect(201),
    );
    await e.post(`${anuncio.ruta}/anuncio`).expect(409);
    await e.post(`/contratos/${contrato}/cancelar-programado`).expect(201);
    expect((await anuncioDe(anuncio.id)).estado).toBe('CERRADO');
    const otro = cuerpo(await e.post(`${anuncio.ruta}/anuncio`).expect(201));
    expect(otro.id).not.toBe(anuncio.id);
    expect(otro.se_ve).toBe(true);
  });

  it('si quien vive ahí decide quedarse, el anuncio que ya estaba no se ve ni se puede activar', async () => {
    const { ruta, unidadId } = await unidadConFicha(e);
    const contrato = idDe(await nuevo(unidadId).expect(201));
    // La foto es de antes de que viviera alguien ahí.
    await prueba.prisma.fotoUnidad.updateMany({
      where: { unidad_id: unidadId },
      data: { tomada_en: new Date(enDias(-60)) },
    });
    await e.post(`/contratos/${contrato}/aviso-no-renovacion`).expect(201);
    const anuncio = idDe(await e.post(`${ruta}/anuncio`).expect(201));
    await e
      .post(`/contratos/${contrato}/cancelar-aviso-no-renovacion`)
      .expect(201);
    expect(cuerpo(await e.get(`${ruta}/anuncio`)).anuncio).toMatchObject({
      se_ve: false,
      no_se_ve_por: ['UNIDAD_OCUPADA'],
    });
    await e.post(`/anuncios/${anuncio}/pausar`).expect(200);
    expect(
      cuerpo(await e.post(`/anuncios/${anuncio}/activar`).expect(409)).codigo,
    ).toBe('UNIDAD_OCUPADA');
  });

  describe('a la vez', () => {
    const seVen = async () => {
      const filas = await prueba.prisma.anuncio.findMany({
        select: {
          estado: true,
          confirmado_en: true,
          oculto_en: true,
          cerrado_en: true,
          unidad: { select: SELECT_LUGAR },
        },
      });
      return filas.map((fila) => ({
        sinCerrar: fila.cerrado_en === null,
        se_ve: visibilidadDe(fila, new Date()).se_ve,
      }));
    };
    const CAMINOS = [
      ['uno nuevo', (id: string) => nuevo(id)],
      ['uno que ya existía', (id: string) => existente(id)],
    ] as const;
    const unidadOcupada = async (contratos = 1) => {
      expect(await prueba.prisma.contrato.count()).toBe(contratos);
      for (const { sinCerrar, se_ve } of await seVen()) {
        expect([sinCerrar, se_ve]).toEqual([false, false]);
      }
    };

    it.each(CAMINOS)(
      'publicar justo antes de crear %s: se alcanza a publicar y se cierra',
      async (_caso, crear) => {
        const { unidadId, ruta } = await unidadConFicha(e);
        const [publicado, contrato] = await enFila(
          prueba.prisma,
          { tabla: 'Unidad', id: unidadId },
          () => e.post(`${ruta}/anuncio`),
          () => crear(unidadId),
        );
        expect([publicado.status, contrato.status]).toEqual([201, 201]);
        await unidadOcupada();
        expect(await prueba.prisma.anuncio.count()).toBe(1);
      },
    );

    it.each(CAMINOS)(
      'crear %s justo antes de publicar: ya no se puede publicar',
      async (_caso, crear) => {
        const { unidadId, ruta } = await unidadConFicha(e);
        const [contrato, publicado] = await enFila(
          prueba.prisma,
          { tabla: 'Unidad', id: unidadId },
          () => crear(unidadId),
          () => e.post(`${ruta}/anuncio`),
        );
        expect(contrato.status).toBe(201);
        expect([publicado.status, cuerpo(publicado).codigo]).toEqual([
          409,
          'UNIDAD_OCUPADA',
        ]);
        expect(await prueba.prisma.anuncio.count()).toBe(0);
      },
    );

    it('aceptar una invitación mientras se publica, en los dos órdenes', async () => {
      for (const publicaPrimero of [true, false]) {
        e = await Escenario.crear(prueba.app);
        const { unidadId, ruta } = await unidadConFicha(e);
        const responder = await invitacionTomada(unidadId);
        const publicar = () => e.post(`${ruta}/anuncio`);
        const aceptar = () => responder('ES_QUIEN_ME_ARRIENDA');
        const r = await enFila(
          prueba.prisma,
          { tabla: 'Unidad', id: unidadId },
          publicaPrimero ? publicar : aceptar,
          publicaPrimero ? aceptar : publicar,
        );
        expect(r.map(({ status }) => status)).toEqual(
          publicaPrimero ? [201, 200] : [200, 409],
        );
        await unidadOcupada(publicaPrimero ? 1 : 2);
      }
    });

    it('sin nada que las ordene, muchas veces', async () => {
      for (let i = 0; i < 10; i += 1) {
        // Otra cuenta cada vez: desde la sexta vivienda piden una matrícula.
        e = await Escenario.crear(prueba.app);
        const { unidadId, ruta } = await unidadConFicha(e);
        const [publicado, contrato] = await Promise.all([
          e.post(`${ruta}/anuncio`),
          i % 2 ? nuevo(unidadId) : existente(unidadId),
        ]);
        expect(contrato.status).toBe(201);
        expect([201, 409]).toContain(publicado.status);
        await unidadOcupada(i + 1);
      }
    }, 60_000);

    it('quien guarda el anuncio justo cuando le hacen el contrato no se traba con él', async () => {
      const c = await Conversando.crear(prueba, e);
      let creando!: Promise<{ status: number }>;
      // Los mismos dos bloqueos de guardar, en su orden: la cuenta y después el anuncio.
      await prueba.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${c.persona.id}::uuid FOR NO KEY UPDATE`;
        creando = Promise.resolve(
          nuevo(c.anuncio.unidadId, { conversacion_id: c.id }),
        );
        await esperandoBloqueo(prueba.prisma, 1);
        await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${c.anuncio.id}::uuid FOR KEY SHARE`;
      });
      expect((await creando).status).toBe(201);
      expect((await anuncioDe(c.anuncio.id)).estado).toBe('CERRADO');
    });

    it('con quien escribe, visita, guarda, pregunta o quita el anuncio: nadie se traba y todo queda cerrado una vez', async () => {
      for (let i = 0; i < 6; i += 1) {
        e = await Escenario.crear(prueba.app);
        const anuncio: AnuncioDePrueba = await anuncioPublicado(e);
        const personas = [
          await Conversando.crear(prueba, e, { anuncio }),
          await Conversando.crear(prueba, e, { anuncio }),
          await Conversando.crear(prueba, e, { anuncio }),
        ];
        const [a, b, c] = personas;
        const visita = await a.confirmada([enHoras(24)]);
        const propuesta = await b.propuesta([enHoras(24)]);
        const nadie = await quienBusca(e);
        const r = await Promise.all([
          nuevo(anuncio.unidadId, { conversacion_id: c.id }),
          a.cancelar('busca', visita),
          b.escoger(propuesta),
          a.escribir('busca', 'uno'),
          b.escribir('arrienda', 'dos'),
          c.escribir('busca', 'tres'),
          c.proponer([enHoras(30)]),
          e.post(
            `/portal/anuncios/${anuncio.codigo}/preguntar`,
            pregunta(),
            nadie.token,
          ),
          e.post(`/inquilino/guardados/${anuncio.codigo}`, {}, c.persona.token),
          ...(i % 2 ? [e.post(`/anuncios/${anuncio.id}/quitar`)] : []),
        ]);
        expect(r.map(({ status }) => status).filter((s) => s >= 500)).toEqual(
          [],
        );
        expect(r[0].status).toBe(201);
        const fila = await anuncioDe(anuncio.id);
        expect(fila.cerrado_en).not.toBeNull();
        const conversaciones = await prueba.prisma.conversacion.findMany({
          where: { anuncio_id: anuncio.id },
          include: { visitas: true },
        });
        for (const { id, estado, visitas } of conversaciones) {
          if (id === c.id && fila.motivo_cierre === 'SE_ARRENDO') {
            expect(estado).toBe('ABIERTA');
            continue;
          }
          if (id === c.id) continue;
          expect(estado).toBe('CERRADA');
          for (const v of visitas) {
            expect(['CANCELADA', 'REEMPLAZADA']).toContain(v.estado);
          }
          expect(
            await prueba.prisma.alerta.count({
              where: {
                conversacion_id: id,
                inquilino_id: { not: null },
                tipo: { in: ['ANUNCIO_ARRENDADO', 'CONVERSACION_CERRADA'] },
              },
            }),
          ).toBe(1);
        }
      }
    }, 120_000);
  });
});
