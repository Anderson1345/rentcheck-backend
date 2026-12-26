import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { cerrarAnuncio } from '../src/anuncio/cerrar-anuncio';
import { recordarVisitasDeHoy } from '../src/conversacion/visita/recordar-visitas';
import { elArrendador } from '../src/hecho/registrar-hecho';
import {
  Conversando,
  elDia,
  enHoras,
  HORA_MS,
  RECIBE,
  yaPaso,
} from './conversacion.datos';
import { LUGAR_PRIVADO } from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { fechaDeTexto } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

describe('Visitas (BK3 H5)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let c: Conversando;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    c = await Conversando.crear(prueba, e);
  });

  const codigo = async (
    peticion: PromiseLike<{ status: number; body: unknown }>,
  ) => {
    const { status, body } = await peticion;
    return [status, (body as { codigo?: string }).codigo];
  };
  const enPie = (id = c.id) =>
    prueba.prisma.visita.count({
      where: {
        conversacion_id: id,
        estado: { in: ['PROPUESTA', 'CONFIRMADA'] },
      },
    });

  describe('proponer', () => {
    it('quien busca ve los horarios en orden, pero no quién recibe ni dónde; se le avisa', async () => {
      const [tarde, temprano] = [enHoras(50), enHoras(26)];
      const visita = await c.propuesta([tarde, temprano]);
      expect(visita).toMatchObject({
        estado: 'PROPUESTA',
        horarios: [temprano, tarde],
        recibe: RECIBE,
        con_otra_visita: [],
      });
      expect(await c.ver('busca')).toMatchObject({
        toca: 'ESCOGER_HORARIO',
        visita: {
          id: visita.id,
          estado: 'PROPUESTA',
          horarios: [temprano, tarde],
          escogido: null,
          lugar: null,
        },
      });
      expect(await c.hechos()).toEqual([
        'CONVERSACION_ABIERTA',
        'VISITA_PROPUESTA',
      ]);
      expect(await c.avisos('busca', true)).toMatchObject([
        { tipo: 'VISITA_PROPUESTA' },
      ]);
    });

    it.each<[string, unknown, string]>([
      ['ninguno', [], 'VALIDACION'],
      [
        'cuatro',
        [enHoras(2), enHoras(3), enHoras(4), enHoras(5)],
        'VALIDACION',
      ],
      ['sin zona horaria', [enHoras(5).replace('Z', '')], 'VALIDACION'],
      ['solo el día', [enHoras(48).slice(0, 10)], 'VALIDACION'],
      ['no es una lista', enHoras(5), 'VALIDACION'],
      ['una fecha que no existe', ['2099-02-31T99:00:00Z'], 'VALIDACION'],
      ['en media hora', [enHoras(0.5)], 'HORARIOS_INVALIDOS'],
      ['ayer', [enHoras(-24)], 'HORARIOS_INVALIDOS'],
      ['en 31 días', [enHoras(31 * 24)], 'HORARIOS_INVALIDOS'],
      [
        'uno bueno y uno malo',
        [enHoras(5), enHoras(0.5)],
        'HORARIOS_INVALIDOS',
      ],
      [
        'dos en el mismo minuto',
        [enHoras(5), enHoras(5).replace(':00.000Z', ':30.000Z')],
        'HORARIOS_INVALIDOS',
      ],
    ])('%s: 400', async (_, horarios, esperado) => {
      expect(
        await codigo(
          c.post('arrienda', '/visitas', { horarios, recibe: RECIBE }),
        ),
      ).toEqual([400, esperado]);
      expect(await prueba.prisma.visita.count()).toBe(0);
    });

    it('en una hora y en 30 días exactos sí; con otra zona es el mismo instante; sin quién recibe, no', async () => {
      const visita = await c.propuesta([
        new Date(Date.parse(enHoras(6)) - 5 * HORA_MS)
          .toISOString()
          .replace('Z', '-05:00'),
        enHoras(30 * 24),
      ]);
      expect(visita.horarios[0]).toBe(enHoras(6));
      await c.proponer([enHoras(1 + 1 / 60)]).expect(201);
      for (const recibe of ['', '  ', undefined, 'a'.repeat(81)]) {
        await c
          .post('arrienda', '/visitas', { horarios: [enHoras(5)], recibe })
          .expect(400);
      }
    });

    it('otra vez, también a la vez, reemplaza la anterior y queda una sola', async () => {
      const primera = await c.propuesta();
      const estados = await Promise.all(
        [30, 31, 32, 33].map((h) =>
          c.proponer([enHoras(h)]).then(({ status }) => status),
        ),
      );
      expect(estados).toEqual([201, 201, 201, 201]);
      expect(await enPie()).toBe(1);
      expect(
        await prueba.prisma.visita.count({ where: { estado: 'REEMPLAZADA' } }),
      ).toBe(4);
      expect(await codigo(c.escoger(primera))).toEqual([
        409,
        'VISITA_YA_CAMBIO',
      ]);
      expect(await enPie()).toBe(1);
      expect((await c.ver('busca')).visita).toMatchObject({
        estado: 'PROPUESTA',
        lugar: null,
      });
    });

    it('reemplazar una confirmada dice que esa hora ya no vale y deja de mostrar el lugar', async () => {
      const cuando = elDia(2, 15);
      await c.confirmada([cuando.toISOString()]);
      await c.proponer([enHoras(80)]).expect(201);
      const { visita } = await c.ver('busca');
      expect(visita).toMatchObject({ estado: 'PROPUESTA', lugar: null });
      const [aviso] = await c.avisos('busca', true);
      expect(aviso.mensaje).toBe(
        `Cambió la visita que tenías el ${fechaDeTexto(cuando.toISOString())} a las 3:00 p. m.: esa hora ya no vale. Escoge una nueva.`,
      );
    });
  });

  describe('responder', () => {
    it('escoger uno la confirma: ahí ve la dirección, el lugar y quién recibe; se le avisa a quien arrienda', async () => {
      const cuando = elDia(1, 9);
      const propuesta = await c.propuesta([cuando.toISOString()]);
      const r = await c.escoger(propuesta).expect(200);
      expect(r.body).toMatchObject({
        toca: 'IR_A_LA_VISITA',
        visita: {
          estado: 'CONFIRMADA',
          escogido: cuando.toISOString(),
          lugar: {
            direccion: LUGAR_PRIVADO.direccion,
            ciudad: 'Bogotá',
            nombre: expect.stringContaining(LUGAR_PRIVADO.unidad) as string,
            recibe: RECIBE,
          },
        },
      });
      // Repetirlo, también a la vez, no hace nada.
      const otras = await Promise.all(
        [1, 2].map(() => c.escoger(propuesta).then((x) => x.status)),
      );
      expect(otras).toEqual([200, 200]);
      expect(await c.hechos()).toEqual([
        'CONVERSACION_ABIERTA',
        'VISITA_PROPUESTA',
        'VISITA_CAMBIO_ESTADO:CONFIRMADA',
      ]);
      const [aviso, ...mas] = await c.avisos('arrienda', true);
      expect(mas).toEqual([]);
      expect(aviso).toMatchObject({ tipo: 'VISITA_RESPONDIDA' });
      expect(aviso.mensaje).toContain(
        `${fechaDeTexto(cuando.toISOString())} a las 9:00 a. m.`,
      );
      expect(await codigo(c.escoger(propuesta, enHoras(99)))).toEqual([
        409,
        'VISITA_YA_CAMBIO',
      ]);
    });

    it('un horario que no propusieron, uno que ya pasó y la visita de otra conversación no se pueden escoger', async () => {
      const visita = await c.propuesta();
      expect(await codigo(c.escoger(visita, enHoras(25)))).toEqual([
        409,
        'HORARIO_NO_PROPUESTO',
      ]);
      expect(await codigo(c.escoger(visita, 'mañana'))).toEqual([
        400,
        'VALIDACION',
      ]);
      const pasado = new Date(Date.now() - 1000).toISOString();
      await prueba.prisma.visita.update({
        where: { id: visita.id },
        data: { horarios: [pasado, visita.horarios[1]] },
      });
      expect(await codigo(c.escoger(visita, pasado))).toEqual([
        409,
        'HORARIO_YA_PASO',
      ]);
      const otra = await Conversando.crear(prueba, e, { persona: c.persona });
      await otra.escoger(visita).expect(404);
      await c.escoger({ ...visita, id: randomUUID() }).expect(404);
      expect((await c.ver('busca')).visita?.estado).toBe('PROPUESTA');
    });

    it('ninguno le sirve: quien arrienda propone otros', async () => {
      const visita = await c.propuesta();
      const ninguno = () =>
        c.post('busca', `/visitas/${visita.id}/ninguno-sirve`);
      await ninguno().expect(200);
      await ninguno().expect(200);
      expect((await c.ver('arrienda')).toca).toBe('PROPONER_OTRO_HORARIO');
      expect(await codigo(c.escoger(visita))).toEqual([
        409,
        'VISITA_YA_CAMBIO',
      ]);
      expect(await c.avisos('arrienda', true)).toMatchObject([
        { tipo: 'VISITA_RESPONDIDA' },
      ]);
      await c.confirmada();
      expect(await enPie()).toBe(1);
    });

    it('dos a la misma hora se permiten, y a quien arrienda se le dice; a quien busca, no', async () => {
      const cuando = elDia(3, 11).toISOString();
      const otra = await Conversando.crear(prueba, e);
      const vecino = await Escenario.crear(prueba.app, 'Otra Persona');
      const ajena = await Conversando.crear(prueba, vecino);
      await ajena.confirmada([cuando]);
      await c.confirmada([cuando]);
      expect((await c.ver('arrienda')).visita?.con_otra_visita).toEqual([]);
      const propuesta = await otra.propuesta([enHoras(5), cuando]);
      expect(propuesta.con_otra_visita).toEqual([cuando]);
      const r = await otra.escoger(propuesta, cuando).expect(200);
      expect(JSON.stringify(r.body)).not.toContain('con_otra_visita');
      for (const cada of [c, otra]) {
        expect((await cada.ver('arrienda')).visita).toMatchObject({
          estado: 'CONFIRMADA',
          con_otra_visita: [cuando],
        });
      }
      const [aviso] = await otra.avisos('arrienda', true);
      expect(aviso.mensaje).toContain('Ya tenías otra visita a esa misma hora');
    });

    it('escoger y reemplazar a la vez: gana uno, y nunca queda confirmada una reemplazada', async () => {
      for (let i = 0; i < 8; i += 1) {
        const visita = await c.propuesta();
        const [escogio, propuso] = await Promise.all([
          c.escoger(visita).then((x) => x.status),
          c.proponer([enHoras(40 + i)]).then((x) => x.status),
        ]);
        expect([200, 409]).toContain(escogio);
        expect(propuso).toBe(201);
        expect(await enPie()).toBe(1);
        expect((await c.ver('busca')).visita).toMatchObject({
          estado: 'PROPUESTA',
          lugar: null,
        });
      }
    });

    it('escoger y cancelar a la vez, y dos horarios a la vez: queda un solo resultado', async () => {
      const visita = await c.propuesta();
      const dos = await Promise.all(
        visita.horarios.map((h) => c.escoger(visita, h).then((x) => x.status)),
      );
      expect(dos.sort()).toEqual([200, 409]);
      const nueva = await c.propuesta();
      const [, cancelo] = await Promise.all([
        c.escoger(nueva).then((x) => x.status),
        c.cancelar('arrienda', nueva).then((x) => x.status),
      ]);
      expect(cancelo).toBe(200);
      expect((await c.ver('busca')).visita).toMatchObject({
        estado: 'CANCELADA',
        lugar: null,
      });
    });
  });

  describe('cancelar y «no vino»', () => {
    it.each([
      ['arrienda', 'busca'],
      ['busca', 'arrienda'],
    ] as const)(
      'cancela %s: se avisa a %s y la dirección deja de verse',
      async (quien, otro) => {
        const visita = await c.confirmada();
        await c.post(otro, '/leida').expect(200);
        const estados = await Promise.all(
          [1, 2].map(() => c.cancelar(quien, visita).then((x) => x.status)),
        );
        expect(estados).toEqual([200, 200]);
        expect((await c.ver(quien)).visita).toMatchObject({
          estado: 'CANCELADA',
          cancelada_por_ti: true,
        });
        expect((await c.ver('busca')).visita?.lugar).toBeNull();
        expect(await c.avisos(otro, true)).toMatchObject([
          { tipo: 'VISITA_CANCELADA' },
        ]);
        expect(await c.avisos(quien, true)).toHaveLength(1);
        // La conversación sigue: se puede proponer otra.
        await c.confirmada();
      },
    );

    it('la reemplazada y la que ya pasó no se cancelan', async () => {
      const vieja = await c.propuesta();
      const visita = await c.confirmada();
      expect(await codigo(c.cancelar('busca', vieja))).toEqual([
        409,
        'VISITA_YA_CAMBIO',
      ]);
      await yaPaso(prueba, visita.id);
      expect(await codigo(c.cancelar('busca', visita))).toEqual([
        409,
        'VISITA_YA_PASO',
      ]);
    });

    it('«no vino»: solo quien arrienda y después de la hora; no avisa', async () => {
      const visita = await c.confirmada();
      const ruta = `/visitas/${visita.id}/no-vino`;
      expect(await codigo(c.post('arrienda', ruta))).toEqual([
        409,
        'VISITA_SIN_PASAR',
      ]);
      await c.post('busca', ruta).expect(404);
      await yaPaso(prueba, visita.id);
      const avisos = await prueba.prisma.alerta.count();
      await c.post('arrienda', ruta).expect(200);
      await c.post('arrienda', ruta).expect(200);
      expect(await prueba.prisma.alerta.count()).toBe(avisos);
      expect((await c.ver('busca')).visita).toMatchObject({
        estado: 'NO_VINO',
        lugar: null,
      });
      expect((await c.hechos()).at(-1)).toBe('VISITA_CAMBIO_ESTADO:NO_VINO');
      const propuesta = await c.propuesta();
      expect(
        await codigo(c.post('arrienda', `/visitas/${propuesta.id}/no-vino`)),
      ).toEqual([409, 'VISITA_YA_CAMBIO']);
    });

    it('con un bloqueo la visita confirmada sigue en pie para los dos, y cualquiera la puede cancelar', async () => {
      const visita = await c.confirmada();
      await c.post('arrienda', '/bloqueo').expect(200);
      expect((await c.ver('busca')).visita).toMatchObject({
        estado: 'CONFIRMADA',
        lugar: { direccion: LUGAR_PRIVADO.direccion },
      });
      await c.cancelar('arrienda', visita).expect(200);
      expect(await c.avisos('busca', true)).toMatchObject([
        { tipo: 'VISITA_CANCELADA' },
      ]);
      expect((await c.ver('busca')).visita?.lugar).toBeNull();
    });
  });

  it('confirmar, escribir, cancelar y cerrar el anuncio a la vez: nada se traba ni queda en pie', async () => {
    for (let i = 0; i < 10; i += 1) {
      const cada = await Conversando.crear(prueba, e);
      const visita = await cada.propuesta();
      const [quito, ...estados] = await Promise.all([
        e.post(`/anuncios/${cada.anuncio.id}/quitar`).then((x) => x.status),
        cada.escoger(visita).then((x) => x.status),
        cada.escribir('arrienda', 'Hola').then((x) => x.status),
        cada.post('busca', '/whatsapp').then((x) => x.status),
        cada.cancelar('arrienda', visita).then((x) => x.status),
        cada.post('busca', '/cerrar').then((x) => x.status),
        cada.proponer([enHoras(9)]).then((x) => x.status),
      ]);
      expect(quito).toBeLessThan(300);
      for (const estado of estados) expect([200, 201, 409]).toContain(estado);
      expect(await enPie(cada.id)).toBe(0);
      expect(await cada.ver('busca')).toMatchObject({
        estado: 'CERRADA',
        visita: { lugar: null },
      });
    }
  }, 30_000);

  it('si se cierra el anuncio, la visita confirmada se cancela y deja de mostrar el lugar', async () => {
    await c.confirmada();
    await prueba.prisma.$transaction((tx) =>
      cerrarAnuncio(tx, c.anuncio.id, {
        motivo: 'LO_QUITO',
        quien: elArrendador(e.arrendadorId),
      }),
    );
    expect(await c.ver('busca')).toMatchObject({
      estado: 'CERRADA',
      visita: { estado: 'CANCELADA', cancelada_por_ti: false, lugar: null },
    });
  });

  describe('el recordatorio del día', () => {
    it('a los dos, una sola vez aunque corra varias veces a la vez, sin decir dónde es a quien busca', async () => {
      const cuando = elDia(1, 16);
      await c.confirmada([cuando.toISOString()]);
      const deOtroDia = await Conversando.crear(prueba, e);
      await deOtroDia.confirmada([elDia(2, 9).toISOString()]);
      const sinConfirmar = await Conversando.crear(prueba, e);
      await sinConfirmar.propuesta([cuando.toISOString()]);
      const cancelada = await Conversando.crear(prueba, e);
      await cancelada.cancelar(
        'busca',
        await cancelada.confirmada([cuando.toISOString()]),
      );
      // El día antes no toca.
      expect(await recordarVisitasDeHoy(prueba.prisma, new Date())).toBe(0);
      const enLaManana = elDia(1, 6);
      const veces = await Promise.all(
        [1, 2, 3].map(() => recordarVisitasDeHoy(prueba.prisma, enLaManana)),
      );
      expect(veces.reduce((a, b) => a + b)).toBe(1);
      expect(await recordarVisitasDeHoy(prueba.prisma, enLaManana)).toBe(0);
      const deHoy = await prueba.prisma.alerta.findMany({
        where: { tipo: 'VISITA_HOY' },
        select: { conversacion_id: true, inquilino_id: true, mensaje: true },
      });
      expect(deHoy).toHaveLength(2);
      expect(new Set(deHoy.map((a) => a.conversacion_id))).toEqual(
        new Set([c.id]),
      );
      const suyo = deHoy.find((a) => a.inquilino_id === c.persona.id)!;
      expect(suyo.mensaje).toBe(
        'Hoy a las 4:00 p. m. tienes una visita. Abre la conversación para ver la dirección y quién te recibe.',
      );
    });

    it('la que ya pasó no se recuerda, y si una falla siguen las demás', async () => {
      const temprano = await Conversando.crear(prueba, e);
      await temprano.confirmada([elDia(1, 7).toISOString()]);
      const rota = await c.confirmada([elDia(1, 14).toISOString()]);
      const buena = await Conversando.crear(prueba, e);
      await buena.confirmada([elDia(1, 15).toISOString()]);
      jest.spyOn(Logger.prototype, 'error').mockImplementation();
      const real = prueba.prisma.$transaction.bind(prueba.prisma) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      let vez = 0;
      const espia = jest
        .spyOn(prueba.prisma, '$transaction')
        .mockImplementation((...args: unknown[]) => {
          vez += 1;
          return vez === 1
            ? Promise.reject(new Error('se cayó'))
            : real(...args);
        });
      try {
        expect(await recordarVisitasDeHoy(prueba.prisma, elDia(1, 8))).toBe(1);
      } finally {
        espia.mockRestore();
      }
      expect(await buena.avisos('busca', true)).toMatchObject([
        { tipo: 'VISITA_HOY' },
      ]);
      // La que falló queda para la siguiente.
      expect(
        await prueba.prisma.visita.findUniqueOrThrow({
          where: { id: rota.id },
          select: { recordada_en: true },
        }),
      ).toEqual({ recordada_en: null });
      expect(await recordarVisitasDeHoy(prueba.prisma, elDia(1, 8))).toBe(1);
    });
  });
});
