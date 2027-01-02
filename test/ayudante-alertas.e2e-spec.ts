import type { PermisoAyudante } from '@prisma/client';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { DespachoService } from '../src/push/despacho.service';
import { Ayudante, TODOS } from './ayudante.datos';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { CanalPushFalso } from './helpers/canal-push-falso';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

interface Feed {
  no_leidas: number;
  items: {
    id: string;
    tipo: string;
    mensaje: string;
    recurso: { tipo: string; id: string; contrato_id: string | null } | null;
    ayudo_a: { acceso_id: string; nombre: string } | null;
  }[];
}

describe('Los avisos de quien ayuda (e2e, BK4 J3)', () => {
  let prueba: AppDePrueba;
  const push = new CanalPushFalso();
  let dueno: Escenario;
  let arriendo: Vinculado;

  beforeAll(async () => {
    prueba = await levantarApp({ push });
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    push.activo = false;
    dueno = await Escenario.crear(prueba.app, 'Rosalba Quintanilla');
    arriendo = await dueno.vinculado();
  });

  const feed = async (quien: Escenario, token?: string) =>
    (await quien.get('/alertas/feed', token).expect(200)).body as Feed;
  const conteo = async (quien: Escenario) =>
    (
      (await quien.get('/alertas/conteo').expect(200)).body as {
        no_leidas: number;
      }
    ).no_leidas;
  const ayudante = (permisos: PermisoAyudante[]) =>
    Ayudante.crear(prueba.app, dueno, permisos);
  const pedirArreglo = async () =>
    idDe(
      await dueno
        .subir('/solicitudes-mantenimiento', arriendo.inquilino)
        .field('unidadId', arriendo.contrato.unidad.id)
        .field('descripcion', 'Gotea')
        .field('urgencia', 'ALTO')
        .expect(201),
    );

  it('le llegan las de sus permisos, dicen de quién son, y con ese acceso se abren', async () => {
    const pagos = await ayudante(['PAGOS']);
    const arreglos = await ayudante(['ARREGLOS']);
    const contratos = await ayudante(['CONTRATOS']);
    const pago = idDe(await dueno.reportar(arriendo).expect(201));
    await pedirArreglo();
    await dueno
      .post(
        `/inquilino/contratos/${arriendo.id}/aviso-no-renovacion`,
        {},
        arriendo.inquilino,
      )
      .expect(201);

    const tipos = async (a: Ayudante) =>
      (await feed(a.cuenta)).items.map((i) => i.tipo);
    expect(await tipos(pagos)).toEqual(['PAGO_REPORTADO']);
    expect(await tipos(arreglos)).toEqual(['SOLICITUD_MANTENIMIENTO_CREADA']);
    expect(await tipos(contratos)).toEqual(['AVISO_NO_RENOVACION_DADO']);

    const [alerta] = (await feed(pagos.cuenta)).items;
    expect(alerta).toMatchObject({
      ayudo_a: { acceso_id: pagos.acceso, nombre: 'Rosalba Quintanilla' },
      recurso: { tipo: 'PAGO', id: pago, contrato_id: arriendo.id },
    });
    await pagos.get(`/pagos/${alerta.recurso!.id}`).expect(200);

    // Las del dueño son las de siempre: una de cada una y de nadie más.
    const suyas = await feed(dueno);
    expect(suyas.items.every((i) => i.ayudo_a === null)).toBe(true);
    expect(suyas.items.filter((i) => i.tipo === 'PAGO_REPORTADO')).toHaveLength(
      1,
    );
  });

  it('leer la copia no lee la del dueño, ni al revés', async () => {
    const paola = await ayudante(['PAGOS']);
    await dueno.reportar(arriendo).expect(201);
    const antes = await conteo(dueno);
    expect(await conteo(paola.cuenta)).toBe(1);
    const [copia] = (await feed(paola.cuenta)).items;
    await paola.cuenta.patch(`/alertas/${copia.id}/leida`).expect(200);
    expect(await conteo(paola.cuenta)).toBe(0);
    expect(await conteo(dueno)).toBe(antes);
    await dueno.patch(`/alertas/${copia.id}/leida`).expect(404);
  });

  it('al perder el acceso no ve más las de esa persona, ni le llegan nuevas ni salen al celular', async () => {
    const paola = await ayudante(['PAGOS']);
    const codigo = 'ExponentPushToken[paolapaolapaolapaola]';
    await paola.cuenta.post('/avisos/dispositivos', { codigo }).expect(200);
    /** Lo que sale a las 12 del día en Bogotá, sea la hora que sea aquí: de noche casi nada sale. */
    const despachar = async () => {
      const mediodia = new Date();
      mediodia.setUTCHours(17, 0, 0, 0);
      if (mediodia.getTime() <= Date.now()) {
        mediodia.setUTCDate(mediodia.getUTCDate() + 1);
      }
      push.enviados = [];
      push.activo = true;
      await prueba.app.get(DespachoService).despachar(mediodia);
      push.activo = false;
      return push.enviados
        .filter(({ para }) => para === codigo)
        .map((m) => m.titulo);
    };
    await dueno.reportar(arriendo).expect(201);
    expect(await despachar()).toEqual(['Pago por revisar']);
    const [copia] = (await feed(paola.cuenta)).items;

    await dueno.post(`/ayudantes/${paola.acceso}/quitar`).expect(204);
    // Una copia que entró justo cuando se quitaba: sin leer y sin salir.
    await prueba.prisma.alerta.create({
      data: {
        arrendador_id: paola.cuenta.arrendadorId,
        acceso_ayudante_id: paola.acceso,
        tipo: 'PAGO_REPORTADO',
        mensaje: 'tarde',
      },
    });
    await dueno.reportar(arriendo).expect(201);

    const { items, no_leidas } = await feed(paola.cuenta);
    expect(items.map((i) => i.tipo)).toEqual(['AYUDANTE_SE_CERRO']);
    expect(no_leidas).toBe(1);
    await paola.cuenta.patch(`/alertas/${copia.id}/leida`).expect(404);
    expect(await despachar()).toEqual(['Cambió quién ayuda']);
  });

  it('las tareas diarias no dejan de avisarle al dueño porque quien ayuda no leyó, ni repiten', async () => {
    const paola = await ayudante(['ARREGLOS']);
    await pedirArreglo();
    await prueba.prisma.solicitudMantenimiento.updateMany({
      data: { creado_en: new Date(Date.now() - 10 * 86_400_000) },
    });
    const tareas = prueba.app.get(AlertaSchedulerService);
    const sinAtender = (arrendador_id: string) =>
      prueba.prisma.alerta.count({
        where: { arrendador_id, tipo: 'SOLICITUD_MANTENIMIENTO_SIN_ATENDER' },
      });
    const enDiasDesdeHoy = (n: number) => new Date(Date.now() + n * 86_400_000);
    await tareas.ejecutarMantenimientoSinAtender();
    await tareas.ejecutarMantenimientoSinAtender();
    expect(await sinAtender(dueno.arrendadorId)).toBe(1);
    expect(await sinAtender(paola.cuenta.arrendadorId)).toBe(1);
    // Sin leer la del dueño, no se repite.
    await tareas.ejecutarMantenimientoSinAtender(enDiasDesdeHoy(1));
    expect(await sinAtender(dueno.arrendadorId)).toBe(1);
    // Leída por él y no por ella, al otro día sí.
    await dueno.patch('/alertas/leidas').expect(200);
    await tareas.ejecutarMantenimientoSinAtender(enDiasDesdeHoy(2));
    expect(await sinAtender(dueno.arrendadorId)).toBe(2);
  });

  it('la lista vieja de alertas no trae copias: no dice de quién son', async () => {
    const paola = await ayudante(TODOS);
    await dueno.reportar(arriendo).expect(201);
    expect((await paola.cuenta.get('/alertas').expect(200)).body).toEqual([]);
    const suyas = (await dueno.get('/alertas').expect(200)).body as object[];
    expect(JSON.stringify(suyas)).not.toContain('acceso_ayudante_id');
    expect(suyas.length).toBeGreaterThan(0);
  });

  it('un contrato de la propia cuenta de quien ayuda sigue avisándole como siempre', async () => {
    const paola = await ayudante(TODOS);
    const suyo = await paola.cuenta.vinculado();
    await paola.cuenta.reportar(suyo, { monto_centavos: '900000' }).expect(201);
    const { items } = await feed(paola.cuenta);
    expect(items.find((i) => i.tipo === 'PAGO_REPORTADO')!.ayudo_a).toBeNull();
  });
});
