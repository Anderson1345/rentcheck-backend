import type { Prisma } from '@prisma/client';
import {
  type CierreDeAnuncio,
  cerrarAnuncio,
} from '../src/anuncio/cerrar-anuncio';
import { avisarAnunciosPorConfirmar } from '../src/anuncio/por-confirmar';
import { sumarDiasUTC } from '../src/common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../src/common/hoy-bogota.util';
import { elArrendador, SISTEMA } from '../src/hecho/registrar-hecho';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  LUGAR_PRIVADO,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

describe('Cerrar un anuncio y avisar que se vence (BK3 H2)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let anuncio: AnuncioDePrueba;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    anuncio = await anuncioPublicado(e);
  });

  const conversar = async (
    datos: Partial<Prisma.ConversacionUncheckedCreateInput> = {},
    visita?: 'PROPUESTA' | 'CONFIRMADA' | 'NO_VINO',
  ) => {
    const persona = await quienBusca(e);
    const enUnaHora = new Date(Date.now() + 60 * 60 * 1000);
    const { id } = await prueba.prisma.conversacion.create({
      data: {
        anuncio_id: anuncio.id,
        inquilino_id: persona.id,
        mensajes: { create: { autor: 'INQUILINO', texto: 'Hola' } },
        ...(visita
          ? {
              visitas: {
                create: {
                  estado: visita,
                  horarios: [enUnaHora],
                  escogido: visita === 'CONFIRMADA' ? enUnaHora : null,
                },
              },
            }
          : {}),
        ...datos,
      },
    });
    return { id, persona: persona.id };
  };
  const cerrar = (cierre: CierreDeAnuncio) =>
    prueba.prisma.$transaction((tx) => cerrarAnuncio(tx, anuncio.id, cierre));
  const hechos = async () =>
    (
      await prueba.prisma.hecho.findMany({
        where: {
          tipo: {
            in: [
              'ANUNCIO_CERRADO',
              'CONVERSACION_CERRADA',
              'VISITA_CAMBIO_ESTADO',
            ],
          },
        },
        orderBy: { secuencia: 'asc' },
      })
    ).map(({ tipo, antes, despues }) => ({ tipo, antes, despues }));
  const alertas = () =>
    prueba.prisma.alerta.findMany({
      where: { inquilino_id: { not: null } },
      select: {
        tipo: true,
        inquilino_id: true,
        conversacion_id: true,
        anuncio_id: true,
        mensaje: true,
      },
    });

  it('si se arrendó: cierra las demás, cancela sus visitas y le avisa una vez a cada persona', async () => {
    const contrato = await e.contrato();
    const elegida = await conversar({ contrato_id: contrato.id }, 'CONFIRMADA');
    const conVisita = await conversar({}, 'CONFIRMADA');
    const propuesta = await conversar({}, 'PROPUESTA');
    const pasada = await conversar({}, 'NO_VINO');
    const cerrada = await conversar({
      estado: 'CERRADA',
      cerrada_en: new Date(),
      motivo_cierre: 'LA_CERRO_QUIEN_BUSCA',
    });
    const sinCuenta = await conversar();
    await prueba.prisma.inquilino.update({
      where: { id: sinCuenta.persona },
      data: { baja_en: new Date() },
    });

    expect(
      await cerrar({
        motivo: 'SE_ARRENDO',
        quien: elArrendador(e.arrendadorId),
        contratoId: contrato.id,
      }),
    ).toBe(true);

    expect(
      await prueba.prisma.anuncio.findUniqueOrThrow({
        where: { id: anuncio.id },
      }),
    ).toMatchObject({
      estado: 'CERRADO',
      motivo_cierre: 'SE_ARRENDO',
      contrato_id: contrato.id,
      cerrado_en: expect.any(Date) as Date,
    });
    const conversacion = async (id: string) => {
      const { estado, motivo_cierre, visitas } =
        await prueba.prisma.conversacion.findUniqueOrThrow({
          where: { id },
          include: { visitas: true },
        });
      return [
        estado,
        motivo_cierre,
        ...visitas.map((v) => [v.estado, v.cancelada_por]),
      ];
    };
    expect(await conversacion(elegida.id)).toEqual([
      'ABIERTA',
      null,
      ['CONFIRMADA', null],
    ]);
    for (const { id } of [conVisita, propuesta]) {
      expect(await conversacion(id)).toEqual([
        'CERRADA',
        'SE_ARRENDO',
        ['CANCELADA', 'ARRENDADOR'],
      ]);
    }
    expect(await conversacion(pasada.id)).toEqual([
      'CERRADA',
      'SE_ARRENDO',
      ['NO_VINO', null],
    ]);
    expect(await conversacion(cerrada.id)).toEqual([
      'CERRADA',
      'LA_CERRO_QUIEN_BUSCA',
    ]);
    expect((await conversacion(sinCuenta.id))[0]).toBe('CERRADA');

    const avisadas = await alertas();
    expect(avisadas.map((a) => a.inquilino_id).sort()).toEqual(
      [conVisita, propuesta, pasada].map(({ persona }) => persona).sort(),
    );
    for (const { tipo, mensaje, conversacion_id, anuncio_id } of avisadas) {
      expect([tipo, anuncio_id]).toEqual(['ANUNCIO_ARRENDADO', anuncio.id]);
      expect(conversacion_id).not.toBeNull();
      for (const dato of ['Rosalba', 'Gertrudis', LUGAR_PRIVADO.direccion]) {
        expect(mensaje).not.toContain(dato);
      }
    }

    // Solo a quien tenía una hora confirmada se le dice que no vaya.
    expect(
      avisadas
        .filter(({ mensaje }) => mensaje.includes('no vayas'))
        .map((a) => a.inquilino_id),
    ).toEqual([conVisita.persona]);

    const escritos = await hechos();
    expect(escritos[0]).toEqual({
      tipo: 'ANUNCIO_CERRADO',
      antes: null,
      despues: { anuncio: anuncio.id, motivo: 'SE_ARRENDO' },
    });
    expect(
      escritos.filter(({ tipo }) => tipo === 'CONVERSACION_CERRADA'),
    ).toHaveLength(4);
    expect(
      escritos.filter(({ tipo }) => tipo === 'VISITA_CAMBIO_ESTADO'),
    ).toEqual([
      {
        tipo: 'VISITA_CAMBIO_ESTADO',
        antes: { estado: 'PROPUESTA' },
        despues: { conversacion: propuesta.id, estado: 'CANCELADA' },
      },
      {
        tipo: 'VISITA_CAMBIO_ESTADO',
        antes: { estado: 'CONFIRMADA' },
        despues: { conversacion: conVisita.id, estado: 'CANCELADA' },
      },
    ]);
  });

  it('si se quitó o fue por reportes: «Conversación cerrada», también la que tenga otro contrato', async () => {
    const otro = await e.contrato();
    const { id } = await conversar({ contrato_id: otro.id }, 'PROPUESTA');
    await cerrar({ motivo: 'REPORTES', quien: SISTEMA });
    expect(await alertas()).toMatchObject([
      { tipo: 'CONVERSACION_CERRADA', conversacion_id: id },
    ]);
    expect(
      await prueba.prisma.conversacion.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ motivo_cierre: 'ANUNCIO_QUITADO' });
    // El sistema no es ninguna de las dos partes.
    expect(await prueba.prisma.visita.findFirstOrThrow()).toMatchObject({
      estado: 'CANCELADA',
      cancelada_por: null,
    });
  });

  it('dos cierres a la vez: gana uno y todo queda escrito una vez', async () => {
    await conversar({}, 'CONFIRMADA');
    const resultados = await Promise.all([
      cerrar({ motivo: 'LO_QUITO', quien: elArrendador(e.arrendadorId) }),
      cerrar({ motivo: 'REPORTES', quien: SISTEMA }),
      e.post(`/anuncios/${anuncio.id}/quitar`).then(() => null),
    ]);
    expect(resultados.filter((r) => r === true).length).toBeLessThanOrEqual(1);
    expect((await hechos()).map(({ tipo }) => tipo)).toEqual([
      'ANUNCIO_CERRADO',
      'CONVERSACION_CERRADA',
      'VISITA_CAMBIO_ESTADO',
    ]);
    expect(await alertas()).toHaveLength(1);
    expect(await cerrar({ motivo: 'LO_QUITO', quien: SISTEMA })).toBe(false);
  });

  it('quitarlo por la app hace todo eso', async () => {
    await conversar({}, 'CONFIRMADA');
    await e.post(`/anuncios/${anuncio.id}/quitar`).expect(200);
    expect(await alertas()).toMatchObject([{ tipo: 'CONVERSACION_CERRADA' }]);
    expect(await hechos()).toHaveLength(3);
  });

  describe('dos días antes de que deje de verse', () => {
    const HOY = hoyEnBogota();
    /** Las 00:05 de Bogotá de hoy, cuando corren las tareas. */
    const ahora = new Date(inicioDelDiaBogota(HOY).getTime() + 5 * 60_000);
    const correr = () => avisarAnunciosPorConfirmar(prueba.prisma, ahora);
    /** Confirmado a las 8 de la noche de Bogotá, hace tantos días. */
    const confirmado = (dias: number, id = anuncio.id) =>
      prueba.prisma.anuncio.update({
        where: { id },
        data: {
          confirmado_en: new Date(
            inicioDelDiaBogota(sumarDiasUTC(HOY, -dias)).getTime() +
              20 * 3_600_000,
          ),
          recordado_en: null,
        },
      });
    const avisos = () =>
      prueba.prisma.alerta.findMany({
        where: { arrendador_id: e.arrendadorId },
        orderBy: { creado_en: 'asc' },
      });

    it('a los 12 días no; a los 13 sí, y una sola vez aunque se corra a la vez', async () => {
      await confirmado(12);
      expect(await correr()).toBe(0);
      await confirmado(13);
      const veces = await Promise.all([correr(), correr(), correr()]);
      expect(veces.reduce((a, b) => a + b)).toBe(1);
      expect(await correr()).toBe(0);
      const [aviso, ...mas] = await avisos();
      expect(mas).toEqual([]);
      expect(aviso).toMatchObject({
        tipo: 'ANUNCIO_POR_CONFIRMAR',
        anuncio_id: anuncio.id,
        contrato_id: null,
      });
      const [anio, mes, dia] = sumarDiasUTC(HOY, 2)
        .toISOString()
        .slice(0, 10)
        .split('-');
      expect(aviso.mensaje).toContain(`antes del ${dia}/${mes}/${anio}`);
    });

    it('confirmar lo renueva: la próxima vez vuelve a avisar', async () => {
      await confirmado(13);
      await correr();
      await e.post(`/anuncios/${anuncio.id}/sigue-libre`).expect(200);
      expect(await correr()).toBe(0);
      await confirmado(13);
      expect(await correr()).toBe(1);
      expect(await avisos()).toHaveLength(2);
    });

    it('si un día no corrieron las tareas, sale después y dice que ya no se ve', async () => {
      await confirmado(20);
      expect(await correr()).toBe(1);
      expect((await avisos())[0].mensaje).toContain('ya no se ve');
    });

    it('ni pausado, ni cerrado, ni con alguien viviendo ahí', async () => {
      await confirmado(13);
      await prueba.prisma.anuncio.update({
        where: { id: anuncio.id },
        data: { estado: 'PAUSADO' },
      });
      const cerrado = await anuncioPublicado(e, {
        estado: 'CERRADO',
        cerrado_en: new Date(),
        motivo_cierre: 'LO_QUITO',
      });
      await confirmado(13, cerrado.id);
      const ocupado = await anuncioPublicado(e);
      await confirmado(13, ocupado.id);
      const { id } = await e.contrato();
      await prueba.prisma.contrato.update({
        where: { id },
        data: { unidad_id: ocupado.unidadId },
      });
      expect(await correr()).toBe(0);
      expect(await avisos()).toEqual([]);
    });
  });
});
