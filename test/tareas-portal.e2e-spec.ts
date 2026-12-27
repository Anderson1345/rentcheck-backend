import { randomBytes } from 'crypto';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { DespachoService } from '../src/push/despacho.service';
import { Conversando, elDia } from './conversacion.datos';
import {
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { CanalPushFalso } from './helpers/canal-push-falso';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

const DEL_PORTAL = [
  'anuncio_por_confirmar',
  'visita_de_hoy',
  'avisame_una_vez_al_dia',
];
const TIPOS = [
  'ANUNCIO_POR_CONFIRMAR',
  'VISITA_HOY',
  'BUSQUEDA_CON_ANUNCIOS',
] as const;
const MINUTO_MS = 60_000;

describe('Las tareas del día del portal (BK3 H8)', () => {
  const canal = new CanalPushFalso();
  let prueba: AppDePrueba;
  let e: Escenario;
  let persona: QuienBusca;
  let tareas: AlertaSchedulerService;
  let despacho: DespachoService;

  beforeAll(async () => {
    prueba = await levantarApp({ push: canal });
    tareas = prueba.app.get(AlertaSchedulerService);
    despacho = prueba.app.get(DespachoService);
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await despacho.enReposo();
    await limpiarBd(prueba.prisma);
    canal.olvidar();
    e = await Escenario.crear(prueba.app);
    persona = await quienBusca(e);
  });
  afterEach(() => {
    delete process.env.PORTAL_ACTIVO;
  });

  /** Mañana a las 00:05, cuando corren las tareas. */
  const MANANA = new Date(elDia(1, 0).getTime() + 5 * MINUTO_MS);
  const correr = async (ahora = MANANA) => {
    const resultados = await tareas.ejecutarTareasDiarias(ahora);
    if (!Array.isArray(resultados)) throw new Error('Ya había una en curso.');
    return resultados;
  };
  const alertas = async (): Promise<Record<string, number>> =>
    Object.fromEntries(
      (
        await prueba.prisma.alerta.groupBy({
          by: ['tipo'],
          where: { tipo: { in: [...TIPOS] } },
          orderBy: { tipo: 'asc' },
          _count: true,
        })
      ).map(({ tipo, _count }) => [tipo, _count]),
    );

  /** Un anuncio por confirmar, una visita mañana y una búsqueda que casa con otro anuncio que salió hoy. */
  async function unDiaCompleto() {
    const c = await Conversando.crear(prueba, e, { persona });
    await c.confirmada([elDia(1).toISOString()]);
    await prueba.prisma.anuncio.update({
      where: { id: c.anuncio.id },
      data: { confirmado_en: elDia(-12), novedad_en: new Date(0) },
    });
    await prueba.prisma.busquedaGuardada.create({
      data: {
        inquilino_id: persona.id,
        habitaciones_minimas: 1,
        zonas: [],
        frecuencia: 'UNA_VEZ_AL_DIA',
        desde: elDia(-1),
      },
    });
    await anuncioPublicado(e, { novedad_en: elDia(0, 0) });
    return c;
  }

  it('las tres van antes de la limpieza; correrlas dos veces, o al día siguiente, no repite ningún aviso', async () => {
    await unDiaCompleto();
    const nombres = (await correr()).map(({ tarea }) => tarea);
    expect(nombres.filter((n) => DEL_PORTAL.includes(n))).toEqual(DEL_PORTAL);
    expect(nombres.indexOf(DEL_PORTAL[2])).toBeLessThan(
      nombres.indexOf('limpieza'),
    );
    // La visita, a los dos.
    const una = {
      ANUNCIO_POR_CONFIRMAR: 1,
      BUSQUEDA_CON_ANUNCIOS: 1,
      VISITA_HOY: 2,
    };
    expect(await alertas()).toEqual(una);
    const todas = await prueba.prisma.alerta.count();
    const segunda = await correr(new Date(MANANA.getTime() + 60 * MINUTO_MS));
    expect(segunda.every(({ estado }) => estado === 'ok')).toBe(true);
    expect(await prueba.prisma.alerta.count()).toBe(todas);
    await correr(new Date(MANANA.getTime() + 24 * 60 * MINUTO_MS));
    expect(await alertas()).toEqual(una);
  });

  it('aunque ya se hayan leído, correrlas otra vez no las repite', async () => {
    await unDiaCompleto();
    await correr();
    await prueba.prisma.alerta.updateMany({
      data: { leida: true, leida_en: MANANA },
    });
    const todas = await prueba.prisma.alerta.count();
    await correr();
    expect(await prueba.prisma.alerta.count()).toBe(todas);
  });

  it('si una falla, las otras dos avisan', async () => {
    await unDiaCompleto();
    const espia = jest
      .spyOn(prueba.prisma.anuncio, 'findMany')
      .mockRejectedValueOnce(new Error('base caída'));
    const resultados = await correr();
    espia.mockRestore();
    expect(
      resultados
        .filter(({ estado }) => estado === 'error')
        .map(({ tarea }) => tarea),
    ).toEqual(['anuncio_por_confirmar']);
    expect(await alertas()).toEqual({
      BUSQUEDA_CON_ANUNCIOS: 1,
      VISITA_HOY: 2,
    });
  });

  it('con el portal apagado no avisan nada; al encenderlo, sí', async () => {
    await unDiaCompleto();
    process.env.PORTAL_ACTIVO = 'no';
    const resultados = await correr();
    expect(resultados.every(({ estado }) => estado === 'ok')).toBe(true);
    expect(await alertas()).toEqual({});
    delete process.env.PORTAL_ACTIVO;
    await correr();
    expect(Object.keys(await alertas())).toHaveLength(3);
  });

  it('el recordatorio de la visita se crea a las 00:05 y llega al celular a las 7, no antes ni dos veces', async () => {
    await unDiaCompleto();
    await despacho.enReposo();
    await prueba.prisma.alerta.deleteMany();
    await prueba.prisma.dispositivoPush.createMany({
      data: [
        { arrendador_id: e.arrendadorId },
        { inquilino_id: persona.id },
      ].map((dueno) => ({
        ...dueno,
        codigo: `ExponentPushToken[${randomBytes(11).toString('hex')}]`,
        registrado_en: new Date(0),
      })),
    });
    await correr();
    const recordatorios = (
      await prueba.prisma.alerta.findMany({
        where: { tipo: 'VISITA_HOY' },
        select: { id: true },
      })
    ).map(({ id }) => id);
    const llegaron = () =>
      canal.enviados
        .map(({ alerta_id }) => alerta_id)
        .filter((id) => recordatorios.includes(id));
    expect(recordatorios).toHaveLength(2);

    await despacho.despachar(MANANA);
    await despacho.despachar(new Date(elDia(1, 7).getTime() - 1));
    expect(canal.enviados).toEqual([]);
    await despacho.despachar(elDia(1, 7));
    expect(llegaron().sort()).toEqual([...recordatorios].sort());
    await despacho.despachar(elDia(1, 8));
    expect(llegaron()).toHaveLength(2);
  });
});
