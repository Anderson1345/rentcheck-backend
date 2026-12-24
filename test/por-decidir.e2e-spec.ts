import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { ENTRADAS_BASE_LEGAL } from '../src/base-legal';
import {
  sumarDiasUTC,
  sumarMesesUTC,
} from '../src/common/fechas-contrato.util';
import { limiteDeAviso } from '../src/common/limite-aviso.util';
import { BASE_LEGAL_PARA_DECIDIR } from '../src/contrato/por-decidir/por-decidir.service';
import type { ContratoPorDecidirDto } from '../src/contrato/por-decidir/por-decidir.dto';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { enDias, hoyDePrueba } from './helpers/fechas.helper';

const dia = (n: number) => new Date(`${enDias(n)}T00:00:00Z`);

/** Sus fechas exactas se comprueban en `por-decidir.util.spec.ts`. */
const limiteDe = (fecha_fin: Date) =>
  limiteDeAviso({ fecha_fin, tipo_plantilla: 'VIVIENDA_URBANA_LEY_820' })!;

describe('Contratos por decidir (BK1 F12)', () => {
  let entorno: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    entorno = await levantarApp();
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
  });

  const listar = async (token = e.token) =>
    (await e.get('/contratos/por-decidir', token).expect(200))
      .body as ContratoPorDecidirDto[];
  const ids = async () => (await listar()).map((c) => c.contrato_id);
  const panel = async () =>
    (
      (await e.get('/arrendadores/panel').expect(200)).body as {
        pendientes: {
          contratos_por_decidir: {
            cantidad: number;
            fecha_limite_mas_cercana: string | null;
          };
        };
      }
    ).pendientes.contratos_por_decidir;
  const terminaEn = async (dias: number, datos: object = {}) => {
    const { id } = await e.contrato();
    await entorno.prisma.contrato.update({
      where: { id },
      data: { fecha_fin: dia(dias), ...datos },
    });
    return id;
  };

  it('salen los activos sin aviso desde 150 días antes, por fecha límite', async () => {
    await terminaEn(151);
    const lejos = await terminaEn(150);
    const pasado = await terminaEn(40);
    const cerca = await terminaEn(120);
    const conAviso = await terminaEn(100);
    await e
      .post(`/contratos/${conAviso}/aviso-no-renovacion`, {})
      .expect((r) => expect(r.status).toBeLessThan(300));
    await terminaEn(100, { terminacionAnticipadaConfirmadaEn: new Date() });

    const lista = await listar();
    expect(lista.map((c) => c.contrato_id)).toEqual([pasado, cerca, lejos]);
    expect(lista.map((c) => c.limite_vencido)).toEqual([true, false, false]);
    expect(lista[0].nota).toContain('ya pasó');
    const limite = limiteDe(dia(120)).toISOString().slice(0, 10);
    expect(lista[1].fecha_limite).toBe(limite);
    expect(await panel()).toEqual({
      cantidad: 3,
      fecha_limite_mas_cercana: limite,
    });

    // Con el aviso cancelado vuelve a estar por decidir.
    await entorno.prisma.avisoNoRenovacion.updateMany({
      where: { contrato_id: conAviso },
      data: { cancelado_en: new Date() },
    });
    expect(await ids()).toContain(conAviso);
  });

  it('en vivienda dice que avisar no basta; en local no inventa un plazo', async () => {
    const vivienda = await terminaEn(120);
    const local = await terminaEn(30, {
      tipo_plantilla: 'LOCAL_COMERCIAL',
    });
    const lista = await listar();
    const de = (id: string) => lista.find((c) => c.contrato_id === id);
    expect(de(vivienda)).toMatchObject({ base_legal: BASE_LEGAL_PARA_DECIDIR });
    expect(de(vivienda)?.nota).toContain('no basta');
    expect(de(local)).toMatchObject({
      fecha_limite: null,
      limite_vencido: false,
      base_legal: [],
    });
    expect(de(local)?.nota).toContain('depende');
    for (const id of BASE_LEGAL_PARA_DECIDIR) {
      expect(ENTRADAS_BASE_LEGAL.find((b) => b.id === id)).toMatchObject({
        estado: 'VERIFICADA',
        visiblePara: expect.arrayContaining(['ARRENDADOR']) as unknown,
      });
    }
  });

  it('cómo ha pagado sale de la cuenta, y lo por confirmar no cuenta como pagado', async () => {
    const inicio = sumarMesesUTC(hoyDePrueba(), -5);
    inicio.setUTCDate(1);
    const id = await terminaEn(100, { fecha_inicio: inicio, dia_pago: 1 });
    const { canon_centavos } = await entorno.prisma.contrato.findUniqueOrThrow({
      where: { id },
      select: { canon_centavos: true },
    });
    const pago = (
      n: number,
      dias: number,
      estado: 'APROBADO' | 'PENDIENTE',
    ) => {
      const periodo = sumarMesesUTC(inicio, n);
      return {
        arrendador_id: e.arrendadorId,
        contrato_id: id,
        monto_centavos: canon_centavos,
        periodo,
        fecha_reportada: sumarDiasUTC(periodo, dias),
        estado,
      };
    };
    await entorno.prisma.pago.createMany({
      data: [
        pago(0, 0, 'APROBADO'),
        pago(1, 9, 'APROBADO'),
        pago(2, 0, 'PENDIENTE'),
      ],
    });
    const [{ pagos }] = await listar();
    expect(pagos).toMatchObject({ a_tiempo: 1, tarde: 1, por_confirmar: 1 });
    expect(pagos.debe).toBeGreaterThanOrEqual(2);
    expect(pagos.deuda_centavos).toBe(pagos.debe * canon_centavos);
  });

  it('trae el aumento de la vista previa, o por qué no', async () => {
    const id = await terminaEn(100);
    expect((await listar())[0]).toMatchObject({
      aumento: null,
      sin_aumento_por: 'INCREMENTO_ANTES_DE_12_MESES',
    });
    await entorno.prisma.contrato.update({
      where: { id },
      data: { fecha_inicio: sumarMesesUTC(hoyDePrueba(), -13) },
    });
    await entorno.prisma.configuracionIpc.deleteMany();
    expect((await listar())[0].sin_aumento_por).toBe('IPC_NO_CONFIGURADO');
    await entorno.prisma.configuracionIpc.create({
      data: { anio: hoyDePrueba().getUTCFullYear() - 1, porcentaje: 5 },
    });
    const previa = await e
      .get(`/contratos/${id}/incremento/vista-previa`)
      .expect(200);
    expect((await listar())[0]).toMatchObject({
      aumento: previa.body as object,
      sin_aumento_por: null,
    });
  });

  it('cuenta arreglos y desacuerdos abiertos, y no trae puntaje ni datos de otro', async () => {
    const k = await e.vinculado();
    await entorno.prisma.contrato.update({
      where: { id: k.id },
      data: { fecha_fin: dia(100) },
    });
    const { unidad_id, inquilino_id } =
      await entorno.prisma.contrato.findUniqueOrThrow({ where: { id: k.id } });
    await entorno.prisma.solicitudMantenimiento.createMany({
      data: (['PENDIENTE', 'EN_PROCESO', 'RESUELTO'] as const).map(
        (estado) => ({
          arrendador_id: e.arrendadorId,
          unidad_id,
          inquilino_id,
          descripcion: 'x',
          urgencia: 'ALTO' as const,
          estado,
        }),
      ),
    });
    await entorno.prisma.desacuerdo.create({
      data: {
        contrato_id: k.id,
        tipo: 'SALDO_NO_ES_ASI',
        abierto_por: 'INQUILINO',
      },
    });
    const [uno] = await listar();
    expect(uno).toMatchObject({
      arreglos_abiertos: 2,
      desacuerdos_abiertos: 1,
    });
    expect(Object.keys(uno).join()).not.toMatch(
      /puntaje|recomend|cedula|telefono/i,
    );
    const otro = await Escenario.crear(entorno.app);
    expect(await listar(otro.token)).toEqual([]);
    await e.get('/contratos/por-decidir', k.inquilino).expect(401);
  });

  it('avisa 15 días antes del límite, una sola vez por fecha de fin', async () => {
    const id = await terminaEn(150);
    const { fecha_fin } = await entorno.prisma.contrato.findUniqueOrThrow({
      where: { id },
    });
    const limite = limiteDe(fecha_fin);
    const cron = entorno.app.get(AlertaSchedulerService);
    // Mediodía de Bogotá de `n` días antes de la fecha límite.
    const correr = (n: number, de = limite) =>
      cron.ejecutarPorDecidir(
        new Date(sumarDiasUTC(de, -n).getTime() + 17 * 3_600_000),
      );
    const alertas = () =>
      entorno.prisma.alerta.findMany({
        where: { contrato_id: id, tipo: 'CONTRATO_POR_DECIDIR' },
      });

    await correr(16);
    expect(await alertas()).toHaveLength(0);
    await correr(15);
    await entorno.prisma.alerta.updateMany({ data: { leida: true } });
    await correr(15);
    await correr(3);
    const [alerta, ...mas] = await alertas();
    expect(mas).toEqual([]);
    expect(alerta.arrendador_id).toBe(e.arrendadorId);
    expect(alerta.mensaje).toContain('no basta');

    // Otra fecha de fin: otra decisión.
    const nueva = sumarMesesUTC(fecha_fin, 1);
    await entorno.prisma.contrato.update({
      where: { id },
      data: { fecha_fin: nueva },
    });
    await correr(10, limiteDe(nueva));
    expect(await alertas()).toHaveLength(2);
    await correr(-1, limiteDe(nueva));
    expect(await alertas()).toHaveLength(2);
  });
});
