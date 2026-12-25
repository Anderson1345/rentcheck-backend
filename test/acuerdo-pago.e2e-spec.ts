import { avisarCuotas } from '../src/acuerdo/avisar-cuotas';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

const CANON = 1_000_000;
const SALDO = 500_000;

interface Cubre {
  concepto: string;
  periodo?: string | null;
  cobro_arreglo_id?: string | null;
  valor_centavos?: number;
}
interface Cuota {
  id: string;
  numero: number;
  valor_centavos: number;
  pagado_centavos: number;
  pendiente_centavos: number;
  estado: string;
  vence: string;
}
interface Acuerdo {
  id: string;
  estado: string;
  propuesto_por: string;
  total_centavos: number;
  pagado_centavos: number;
  pendiente_centavos: number;
  cubiertos: (Cubre & { abonado_centavos: number })[];
  cuotas: Cuota[];
  cuota_que_toca: string | null;
  con_cuota_vencida: boolean;
  terminar_pedido_por: string | null;
  anterior_id: string | null;
}
interface Lista {
  se_puede_cubrir: (Cubre & { valor_centavos: number; en_acuerdo: boolean })[];
  acuerdos: Acuerdo[];
}
interface Cuenta {
  estadoPago: string;
  periodos: {
    periodo: string;
    estado: string;
    montoAprobadoCentavos: number;
    aPagarCentavos: number;
    en_acuerdo: boolean;
    en_mora: boolean;
  }[];
  saldo_anterior: { pagado: number; pendiente: number } | null;
  acuerdo_vigente: { id: string; cuota_que_toca: string | null } | null;
}

describe('Acuerdo de pago (BK2 G5)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let bucket: AppDePrueba['bucket'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
  });
  afterAll(() => cerrar());

  /** Debe un saldo de antes y al menos tres meses. */
  const conDeuda = (datos: Record<string, unknown> = {}) =>
    e.existenteVinculado({
      cuentas_desde: primerDiaDelMes(-3),
      saldo_anterior_centavos: SALDO,
      ...datos,
    });
  const base = (v: Vinculado) => `/contratos/${v.id}/acuerdos`;
  const suya = (v: Vinculado) => `/inquilino${base(v)}`;
  const lista = async (v: Vinculado) =>
    (await e.get(base(v)).expect(200)).body as Lista;
  const cuenta = async (v: Vinculado) =>
    (await e.get(`/contratos/${v.id}/estado-cuenta`).expect(200))
      .body as Cuenta;
  const todo = async (v: Vinculado): Promise<Cubre[]> =>
    (await lista(v)).se_puede_cubrir.map(
      ({ concepto, periodo, cobro_arreglo_id }) => ({
        concepto,
        ...(periodo ? { periodo } : {}),
        ...(cobro_arreglo_id ? { cobro_arreglo_id } : {}),
      }),
    );
  const enCuotas = (cantidad = 3) => ({
    iguales: { cantidad, primera: enDias(5) },
  });
  /** Lo propone quien vive ahí por todo lo que debe. */
  const propuesto = async (v: Vinculado, cuotas: object = enCuotas()) =>
    (
      await e
        .post(suya(v), { cubre: await todo(v), ...cuotas }, v.inquilino)
        .expect(201)
    ).body as Acuerdo;
  const aceptado = async (v: Vinculado, cuotas?: object) => {
    const { id } = await propuesto(v, cuotas);
    return (
      await e.post(`${base(v)}/${id}/aceptar`, { entiendo: true }).expect(200)
    ).body as Acuerdo;
  };
  const anotar = (v: Vinculado, datos: object) =>
    e.post(`/contratos/${v.id}/pagos`, {
      fecha: enDias(0),
      medio: 'EFECTIVO',
      ...datos,
    });
  const pagarCuota = (v: Vinculado, cuota_id: string, monto_centavos: number) =>
    anotar(v, { concepto: 'CUOTA_ACUERDO', cuota_id, monto_centavos });
  const anular = (pagoId: string) =>
    e.post(`/pagos/${pagoId}/anular`, { motivo: 'VALOR_EQUIVOCADO' });
  const vencer = (cuotaId: string) =>
    prisma.cuotaAcuerdo.update({
      where: { id: cuotaId },
      data: { vence: new Date(enDias(-1)) },
    });
  const error = (r: { body: unknown }) =>
    r.body as { codigo: string; detalles?: Record<string, unknown> };
  const ingresos = async (quien: Escenario) =>
    (
      (await quien.get('/arrendadores/panel').expect(200)).body as {
        anio: { total_actual_centavos: number };
      }
    ).anio.total_actual_centavos;

  it('lo propone cualquiera y solo la otra parte lo acepta: queda al día, con documento y sin poder pagar directo', async () => {
    const v = await conDeuda();
    const { se_puede_cubrir } = await lista(v);
    const total = se_puede_cubrir.reduce((s, d) => s + d.valor_centavos, 0);
    expect(se_puede_cubrir[0]).toMatchObject({
      concepto: 'SALDO_ANTERIOR',
      valor_centavos: SALDO,
    });
    expect(total).toBeGreaterThanOrEqual(SALDO + 3 * CANON);

    const pedido = { cubre: await todo(v), ...enCuotas(3) };
    const previa = (
      await e.post(`${suya(v)}/vista-previa`, pedido, v.inquilino).expect(200)
    ).body as {
      total_centavos: number;
      cuotas: Cuota[];
      por_mes: { arriendo_centavos: number; total_centavos: number }[];
      huella: string;
    };
    expect(previa.total_centavos).toBe(total);
    expect(previa.cuotas.reduce((s, c) => s + c.valor_centavos, 0)).toBe(total);
    expect(previa.por_mes[0]).toMatchObject({
      arriendo_centavos: CANON,
      total_centavos: CANON + previa.cuotas[0].valor_centavos,
    });
    expect((await lista(v)).acuerdos).toEqual([]);

    const acuerdo = (
      await e
        .post(suya(v), { ...pedido, huella: previa.huella }, v.inquilino)
        .expect(201)
    ).body as Acuerdo;
    expect(acuerdo).toMatchObject({
      estado: 'PROPUESTO',
      propuesto_por: 'INQUILINO',
      cuota_que_toca: null,
    });
    // Una propuesta no cambia nada.
    expect((await cuenta(v)).estadoPago).toBe('en_mora');

    expect(
      error(
        await e
          .post(
            `${suya(v)}/${acuerdo.id}/aceptar`,
            { entiendo: true },
            v.inquilino,
          )
          .expect(409),
      ).codigo,
    ).toBe('RESPONDE_LA_OTRA_PARTE');
    const ruta = `${base(v)}/${acuerdo.id}/aceptar`;
    await e.post(ruta, {}).expect(400);
    await e.post(ruta, { entiendo: false }).expect(400);
    const vigente = (await e.post(ruta, { entiendo: true }).expect(200))
      .body as Acuerdo;
    expect(vigente).toMatchObject({
      estado: 'VIGENTE',
      cuota_que_toca: vigente.cuotas[0].id,
      con_cuota_vencida: false,
    });

    const c = await cuenta(v);
    expect(c.estadoPago).toBe('al_dia');
    expect(c.acuerdo_vigente).toMatchObject({ id: acuerdo.id });
    const [primero] = c.periodos;
    expect(primero).toMatchObject({
      estado: 'VENCIDO',
      en_acuerdo: true,
      en_mora: false,
    });

    const panel = (await e.get('/arrendadores/panel').expect(200)).body as {
      morosos: { contrato_id: string }[];
    };
    expect(panel.morosos.map((m) => m.contrato_id)).not.toContain(v.id);

    // Nada de lo cubierto se paga directo, por ninguno de los dos caminos.
    const conCuota = {
      codigo: 'MES_EN_ACUERDO',
      detalles: { cuota_id: vigente.cuotas[0].id },
    };
    for (const cuerpo of [
      { periodo: primero.periodo, monto_centavos: CANON },
      { concepto: 'SALDO_ANTERIOR', monto_centavos: 100_000 },
    ]) {
      expect(error(await anotar(v, cuerpo).expect(409))).toMatchObject(
        conCuota,
      );
    }
    expect(
      error(
        await e
          .reportar(v, { periodo: primero.periodo.slice(0, 10) })
          .expect(409),
      ),
    ).toMatchObject(conCuota);
    expect(
      error(await e.post(`/contratos/${v.id}/paz-y-salvo`).expect(409))
        .detalles,
    ).toMatchObject({ motivo: 'ACUERDO_VIGENTE' });

    // El documento: dice lo que se acordó; la página pública no dice de quién.
    const doc = (
      await e.get(`${suya(v)}/${acuerdo.id}/documento`, v.inquilino).expect(200)
    ).body as { etiqueta: string; codigo_verificacion: string };
    expect(doc.etiqueta).toBe('AP-000001');
    const [, archivo] = [...bucket.archivos].find(([r]) =>
      r.startsWith('acuerdos-de-pago/'),
    )!;
    const texto = textoVisibleDelPdf(archivo);
    expect(texto).toContain('Saldo de antes');
    expect(texto).toContain('no tiene intereses');
    expect(texto).toContain('No cambia el contrato');
    expect(texto).not.toMatch(/t[ií]tulo ejecutivo|proceso/i);
    const pagina = (
      await e
        .get(`/verificar/acuerdo-de-pago/${doc.codigo_verificacion}`)
        .expect(200)
    ).text;
    expect(pagina).toContain('Vigente');
    expect(pagina).not.toContain('Saturnino');
    expect(pagina).not.toContain('Rosalba');
    await e.get(`/verificar/recibo/${doc.codigo_verificacion}`).expect(404);
  });

  it('las cuotas se pagan en orden y por partes, cubren lo más viejo, y todo suma lo mismo hasta cumplirlo', async () => {
    const quien = await Escenario.crear(app, 'Ofelia Barragan');
    const anterior = e;
    e = quien;
    try {
      const v = await conDeuda();
      const a = await aceptado(v, enCuotas(2));
      const [una, dos] = a.cuotas;
      expect(
        error(await pagarCuota(v, dos.id, 100_000).expect(409)),
      ).toMatchObject({
        codigo: 'CUOTA_ANTERIOR_PENDIENTE',
        detalles: { cuota_id: una.id },
      });
      expect(
        error(await pagarCuota(v, una.id, una.valor_centavos + 1).expect(409))
          .codigo,
      ).toBe('SUPERA_LA_CUOTA');
      expect(
        error(
          await anotar(v, {
            concepto: 'CUOTA_ACUERDO',
            monto_centavos: 100_000,
          }).expect(400),
        ).codigo,
      ).toBe('CUOTA_INVALIDA');

      // Un reporte de quien vive ahí, con comprobante: solo cuenta al aprobarse.
      const reporte = idDe(
        await e
          .reportar(v, {
            concepto: 'CUOTA_ACUERDO',
            cuota_id: una.id,
            monto_centavos: '700000',
          })
          .expect(201),
      );
      expect((await lista(v)).acuerdos[0].cuotas[0].estado).toBe('EN_REVISION');
      await e.patch(`/pagos/${reporte}/aprobar`).expect(200);
      let c = await cuenta(v);
      expect(c.saldo_anterior).toMatchObject({ pagado: SALDO, pendiente: 0 });
      expect(c.periodos[0].montoAprobadoCentavos).toBe(200_000);

      await pagarCuota(v, una.id, una.valor_centavos - 700_000).expect(201);
      const ultimo = idDe(
        await pagarCuota(v, dos.id, dos.valor_centavos).expect(201),
      );
      expect((await lista(v)).acuerdos[0]).toMatchObject({
        estado: 'CUMPLIDO',
        pagado_centavos: a.total_centavos,
        pendiente_centavos: 0,
      });
      c = await cuenta(v);
      expect(c.acuerdo_vigente).toBeNull();
      expect(
        c.periodos.filter((p) => p.montoAprobadoCentavos === p.aPagarCentavos)
          .length,
      ).toBeGreaterThanOrEqual(3);
      expect(c.estadoPago).toBe('al_dia');
      // Ingresos cuenta cada peso una vez, igual que si se hubiera pagado directo.
      expect(await ingresos(e)).toBe(a.total_centavos);

      // Anular la última lo vuelve a abrir, y lo pagado más lo que falta sigue dando el total.
      await anular(ultimo).expect((r) => expect(r.status).toBeLessThan(300));
      const [otraVez] = (await lista(v)).acuerdos;
      expect(otraVez).toMatchObject({
        estado: 'VIGENTE',
        pagado_centavos: una.valor_centavos,
        pendiente_centavos: dos.valor_centavos,
        cuota_que_toca: dos.id,
      });
      expect(await ingresos(e)).toBe(una.valor_centavos);
      expect(
        await prisma.alerta.count({
          where: { contrato_id: v.id, tipo: 'ACUERDO_CUMPLIDO' },
        }),
      ).toBe(2);
    } finally {
      e = anterior;
    }
  });

  it('con una cuota vencida vuelve la mora y quien arrienda puede terminarlo; si no, hace falta que el otro acepte', async () => {
    const v = await conDeuda();
    const a = await aceptado(v);
    await pagarCuota(v, a.cuotas[0].id, 600_000).expect(201);
    const terminar = `${base(v)}/${a.id}/terminar`;

    // Sin cuotas vencidas, quien arrienda solo lo puede pedir.
    expect((await e.post(terminar).expect(200)).body).toMatchObject({
      estado: 'VIGENTE',
      terminar_pedido_por: 'ARRENDADOR',
    });
    expect(error(await e.post(terminar).expect(409)).codigo).toBe(
      'YA_SE_PIDIO',
    );
    expect(
      error(
        await e
          .post(`${terminar}/respuesta`, { respuesta: 'ACEPTO' })
          .expect(409),
      ).codigo,
    ).toBe('RESPONDE_LA_OTRA_PARTE');
    const respuesta = `${suya(v)}/${a.id}/terminar/respuesta`;
    expect(
      (
        await e
          .post(respuesta, { respuesta: 'NO_ACEPTO' }, v.inquilino)
          .expect(200)
      ).body,
    ).toMatchObject({ estado: 'VIGENTE', terminar_pedido_por: null });

    await vencer(a.cuotas[0].id);
    const c = await cuenta(v);
    expect(c.estadoPago).toBe('en_mora');
    expect(c.periodos[0]).toMatchObject({ en_acuerdo: true, en_mora: true });
    expect((await e.post(terminar).expect(200)).body).toMatchObject({
      estado: 'TERMINADO',
      pagado_centavos: 600_000,
    });
    // Lo pagado se queda donde cubrió y lo demás vuelve a sus meses.
    const despues = await lista(v);
    expect(despues.se_puede_cubrir.every((d) => !d.en_acuerdo)).toBe(true);
    expect(
      despues.se_puede_cubrir.reduce((s, d) => s + d.valor_centavos, 0),
    ).toBe(a.total_centavos - 600_000);
    expect((await cuenta(v)).saldo_anterior).toMatchObject({ pendiente: 0 });
    // Y ya se puede pagar directo.
    await anotar(v, {
      periodo: c.periodos[1].periodo,
      monto_centavos: CANON,
    }).expect(201);
  });

  it('si la deuda cambió, si hay un pago sin responder o si no hay cuenta, no se puede', async () => {
    const v = await conDeuda();
    const a = await propuesto(v);
    const [mes] = (await cuenta(v)).periodos;
    const reporte = idDe(
      await e
        .reportar(v, {
          periodo: mes.periodo.slice(0, 10),
          monto_centavos: '300000',
        })
        .expect(201),
    );
    const aceptar = () =>
      e.post(`${base(v)}/${a.id}/aceptar`, { entiendo: true });
    expect(error(await aceptar().expect(409)).codigo).toBe('PAGO_POR_REVISAR');
    await e.patch(`/pagos/${reporte}/aprobar`).expect(200);
    const cambio = error(await aceptar().expect(409));
    expect(cambio.codigo).toBe('DEUDA_CAMBIO');
    expect(cambio.detalles).toMatchObject({
      total_centavos: a.total_centavos - 300_000,
    });
    // Se contrapropone: la anterior queda reemplazada y solo hay una abierta.
    const otra = (
      await e
        .post(base(v), { cubre: await todo(v), ...enCuotas(4) })
        .expect(201)
    ).body as Acuerdo;
    expect(otra).toMatchObject({
      propuesto_por: 'ARRENDADOR',
      anterior_id: a.id,
    });
    expect((await lista(v)).acuerdos.map((x) => x.estado)).toEqual([
      'PROPUESTO',
      'REEMPLAZADO',
    ]);
    expect(error(await aceptar().expect(409)).codigo).toBe('PROPUESTA_CERRADA');
    expect(
      error(
        await e
          .post(`${suya(v)}/${otra.id}/retirar`, {}, v.inquilino)
          .expect(409),
      ).codigo,
    ).toBe('NO_ES_TU_PROPUESTA');
    expect(
      (
        await e
          .post(`${suya(v)}/${otra.id}/no-aceptar`, {}, v.inquilino)
          .expect(200)
      ).body,
    ).toMatchObject({ estado: 'NO_ACEPTADO' });

    expect(
      error(
        await e
          .post(base(v), {
            cubre: [{ concepto: 'CANON', periodo: primerDiaDelMes(6) }],
            ...enCuotas(),
          })
          .expect(409),
      ).codigo,
    ).toBe('NO_SE_DEBE');

    const sola = idDe(
      await e.existente({ cuentas_desde: primerDiaDelMes(-2) }).expect(201),
    );
    const { se_puede_cubrir } = (
      await e.get(`/contratos/${sola}/acuerdos`).expect(200)
    ).body as Lista;
    expect(
      error(
        await e
          .post(`/contratos/${sola}/acuerdos`, {
            cubre: [{ concepto: 'CANON', periodo: se_puede_cubrir[0].periodo }],
            ...enCuotas(2),
          })
          .expect(409),
      ).codigo,
    ).toBe('INQUILINO_SIN_CUENTA');
  });

  it('un cambio lleva lo que falta: el de antes sigue hasta que lo acepten y queda reemplazado', async () => {
    const v = await conDeuda();
    const a = await aceptado(v);
    await pagarCuota(v, a.cuotas[0].id, 600_000).expect(201);
    const nuevo = (
      await e.post(base(v), { cubre: [], ...enCuotas(6) }).expect(201)
    ).body as Acuerdo;
    expect(nuevo.total_centavos).toBe(a.total_centavos - 600_000);
    expect((await cuenta(v)).acuerdo_vigente).toMatchObject({ id: a.id });
    await e
      .post(`${suya(v)}/${nuevo.id}/aceptar`, { entiendo: true }, v.inquilino)
      .expect(200);
    const { acuerdos } = await lista(v);
    expect(acuerdos.map((x) => [x.id, x.estado])).toEqual([
      [nuevo.id, 'VIGENTE'],
      [a.id, 'REEMPLAZADO'],
    ]);
    expect(acuerdos[0].anterior_id).toBe(a.id);
    const c = await cuenta(v);
    expect(c.estadoPago).toBe('al_dia');
    expect(c.saldo_anterior).toMatchObject({ pagado: SALDO });
  });

  it('dos a la vez: aceptar y retirar, o aceptar dos veces, dejan un solo resultado', async () => {
    for (const camino of ['retirar', 'aceptar']) {
      const v = await conDeuda();
      const { id } = await propuesto(v);
      const aceptar = () =>
        e.post(`${base(v)}/${id}/aceptar`, { entiendo: true });
      const estados = (
        await Promise.all([
          aceptar(),
          camino === 'aceptar'
            ? aceptar()
            : e.post(`${suya(v)}/${id}/retirar`, {}, v.inquilino),
        ])
      ).map((r) => r.status);
      expect(estados.sort()).toEqual([200, 409]);
      expect(
        await prisma.hecho.count({
          where: { contrato_id: v.id, tipo: 'ACUERDO_CAMBIO_ESTADO' },
        }),
      ).toBe(1);
    }
  });

  it('avisa una vez tres días antes, a quien paga, y una vez al vencerse, a los dos', async () => {
    const v = await conDeuda();
    const a = await aceptado(v, {
      iguales: { cantidad: 2, primera: enDias(3) },
    });
    const avisos = async () =>
      (
        await prisma.alerta.findMany({
          where: {
            contrato_id: v.id,
            tipo: { in: ['CUOTA_POR_VENCER', 'CUOTA_VENCIDA'] },
          },
          orderBy: { creado_en: 'asc' },
          select: { tipo: true, arrendador_id: true },
        })
      ).map((x) => `${x.tipo}:${x.arrendador_id ? 'ARRENDADOR' : 'INQUILINO'}`);
    await avisarCuotas(prisma, new Date());
    await avisarCuotas(prisma, new Date());
    expect(await avisos()).toEqual(['CUOTA_POR_VENCER:INQUILINO']);
    await vencer(a.cuotas[0].id);
    await avisarCuotas(prisma, new Date());
    await avisarCuotas(prisma, new Date());
    expect((await avisos()).slice(1).sort()).toEqual([
      'CUOTA_VENCIDA:ARRENDADOR',
      'CUOTA_VENCIDA:INQUILINO',
    ]);
  });

  it('nadie ajeno lo ve ni lo toca', async () => {
    const v = await conDeuda();
    const { id } = await propuesto(v);
    const otro = await Escenario.crear(app, 'Nicanor Pedraza');
    await otro.get(base(v)).expect(404);
    await otro.post(`${base(v)}/${id}/aceptar`, { entiendo: true }).expect(404);
    const vecino = await e.vinculado();
    await e.get(suya(v), vecino.inquilino).expect(404);
    await e.get(`${base(v)}/${id}/documento`).expect(404);
  });
});
