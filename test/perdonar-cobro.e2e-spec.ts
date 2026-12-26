import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';

const CANON = 1_000_000;
const TOTAL = 300_000;

interface Cobro {
  id: string;
  estado: string;
  valor_centavos: number;
  pagado_centavos: number;
  perdonado_centavos: number;
  perdonado_en: string | null;
  pendiente_centavos: number;
}
interface OtroCobro {
  cobro_arreglo_id: string;
  total: number;
  pagado: number;
  perdonado: number;
  pendiente: number;
}
interface ConCobro {
  v: Vinculado;
  /** Id del arreglo. */
  arreglo: string;
  /** Id del cobro, ya aceptado por TOTAL. */
  cobro: string;
}

describe('Perdonar lo que falta de un cobro de arreglo (BK3 H1)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;

  beforeAll(async () => {
    ({ app, prisma, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
  });
  afterAll(() => cerrar());

  const cobros = (arreglo: string) =>
    `/solicitudes-mantenimiento/${arreglo}/cobros`;
  const proponer = (arreglo: string, valor_centavos = TOTAL) =>
    e.post(cobros(arreglo), { valor_centavos, motivo: 'Se dañó por un golpe' });
  const conPropuesta = async (
    datos: Record<string, unknown> = {},
  ): Promise<ConCobro> => {
    const v = await e.existenteVinculado(datos);
    const arreglo = idDe(
      await e
        .subir('/solicitudes-mantenimiento', v.inquilino)
        .field('unidadId', v.contrato.unidad.id)
        .field('descripcion', 'Se dañó la chapa de la puerta')
        .field('urgencia', 'MEDIO')
        .expect(201),
    );
    await e
      .patch(`/solicitudes-mantenimiento/${arreglo}`, { costo_centavos: TOTAL })
      .expect(200);
    const { cobros: lista } = (await proponer(arreglo).expect(201)).body as {
      cobros: Cobro[];
    };
    return { v, arreglo, cobro: lista[0].id };
  };
  const conCobro = async (
    datos: Record<string, unknown> = {},
  ): Promise<ConCobro> => {
    const c = await conPropuesta(datos);
    await e
      .post(
        `/inquilino/solicitudes/${c.arreglo}/cobros/${c.cobro}/respuesta`,
        { respuesta: 'ACEPTO' },
        c.v.inquilino,
      )
      .expect(200);
    return c;
  };
  const perdonar = (
    { arreglo, cobro }: ConCobro,
    cuerpo: object = { entiendo: true },
    token?: string,
  ) => e.post(`${cobros(arreglo)}/${cobro}/perdonar`, cuerpo, token);
  const anotar = ({ v, cobro }: ConCobro, monto_centavos: number) =>
    e.post(`/contratos/${v.id}/pagos`, {
      fecha: enDias(0),
      medio: 'TRANSFERENCIA',
      concepto: 'ARREGLO',
      cobro_arreglo_id: cobro,
      monto_centavos,
    });
  const reportar = (
    { v, cobro }: ConCobro,
    monto_centavos: number,
    datos: Record<string, string> = {},
  ) =>
    e.reportar(v, {
      concepto: 'ARREGLO',
      cobro_arreglo_id: cobro,
      monto_centavos: String(monto_centavos),
      ...datos,
    });
  const anular = (pago: string) =>
    e.post(`/pagos/${pago}/anular`, { motivo: 'VALOR_EQUIVOCADO' });
  /** El cobro como lo ven los dos, que es igual. */
  const ver = async ({ v, arreglo }: ConCobro): Promise<Cobro> => {
    const [mio, suyo] = await Promise.all([
      e.get(`/solicitudes-mantenimiento/${arreglo}`).expect(200),
      e.get(`/inquilino/solicitudes/${arreglo}`, v.inquilino).expect(200),
    ]);
    const lista = (mio.body as { cobros: Cobro[] }).cobros;
    expect((suyo.body as { cobros: Cobro[] }).cobros).toEqual(lista);
    return lista[0];
  };
  const otrosCobros = async ({ v }: ConCobro) =>
    (
      (await e.get(`/contratos/${v.id}/estado-cuenta`).expect(200)).body as {
        otros_cobros: OtroCobro[];
      }
    ).otros_cobros;
  const error = (r: { status: number; body: unknown }) => [
    r.status,
    (r.body as { codigo?: string }).codigo,
  ];
  const ingresos = async (quien = e): Promise<unknown> => {
    const { anio, ultimos_12_meses } = (
      await quien.get('/arrendadores/panel').expect(200)
    ).body as { anio: unknown; ultimos_12_meses: unknown };
    return { anio, ultimos_12_meses };
  };
  const cuadra = (c: Cobro) =>
    expect(
      c.pagado_centavos + c.perdonado_centavos + c.pendiente_centavos,
    ).toBe(c.valor_centavos);

  it('perdona lo que falta: lo pagado queda con su recibo, Ingresos no cambia y no se vuelve a cobrar', async () => {
    const quien = e;
    e = await Escenario.crear(app);
    try {
      const c = await conCobro();
      const { periodos } = (
        await e.get(`/contratos/${c.v.id}/estado-cuenta`).expect(200)
      ).body as { periodos: { periodo: string }[] };
      for (const { periodo } of periodos) {
        await e
          .post(`/contratos/${c.v.id}/pagos`, {
            fecha: enDias(0),
            medio: 'TRANSFERENCIA',
            periodo: periodo.slice(0, 10),
            monto_centavos: CANON,
          })
          .expect(201);
      }
      const pago = idDe(await anotar(c, 100_000).expect(201));
      const procede = async () =>
        (
          await e
            .get(`/contratos/${c.v.id}/paz-y-salvo/vista-previa`)
            .query({ alcance: 'COMPLETO' })
            .expect(200)
        ).body as { procede: boolean; motivo: string | null };
      expect(await procede()).toMatchObject({
        procede: false,
        motivo: 'OTROS_COBROS_PENDIENTES',
      });

      // Solo quien arrienda, el suyo y diciendo que lo entiende.
      for (const cuerpo of [{}, { entiendo: false }]) {
        expect(error(await perdonar(c, cuerpo))).toEqual([400, 'VALIDACION']);
      }
      await perdonar(c, { entiendo: true }, c.v.inquilino).expect(401);
      const otra = await Escenario.crear(app, 'Otra Persona');
      await perdonar(c, { entiendo: true }, otra.token).expect(404);

      const antes = await ingresos(e);
      const { cobros: lista } = (await perdonar(c).expect(200)).body as {
        cobros: Cobro[];
      };
      expect(lista[0]).toMatchObject({
        estado: 'PERDONADO',
        pagado_centavos: 100_000,
        perdonado_centavos: 200_000,
        pendiente_centavos: 0,
      });
      expect(lista[0].perdonado_en).toEqual(expect.any(String));
      expect(await ver(c)).toEqual(lista[0]);
      expect(await ingresos(e)).toEqual(antes);
      expect(await otrosCobros(c)).toEqual([]);
      expect((await procede()).procede).toBe(true);
      await e
        .get(
          `/inquilino/contratos/${c.v.id}/pagos/${pago}/recibo`,
          c.v.inquilino,
        )
        .expect(200);
      expect((await e.get(`/pagos/${pago}`).expect(200)).body).toMatchObject({
        estado: 'APROBADO',
        monto_centavos: 100_000,
      });

      // Se le avisa a quien vive ahí, sin valores, y queda en la historia.
      const { inquilino_id } = await prisma.contrato.findUniqueOrThrow({
        where: { id: c.v.id },
      });
      const avisos = await prisma.alerta.findMany({
        where: { tipo: 'COBRO_ARREGLO_PERDONADO', contrato_id: c.v.id },
      });
      expect(avisos).toMatchObject([
        { inquilino_id, solicitud_mantenimiento_id: c.arreglo },
      ]);
      expect(avisos[0].mensaje).not.toMatch(/\$|200/);
      const historia = await e
        .get(`/inquilino/contratos/${c.v.id}/historia`, c.v.inquilino)
        .expect(200);
      expect(JSON.stringify(historia.body)).toContain('perdonó');

      // Nada más por pagar, por perdonar ni por proponer.
      expect(error(await anotar(c, 1_000))).toEqual([
        409,
        'SIN_COBRO_POR_PAGAR',
      ]);
      expect(error(await reportar(c, 1_000))).toEqual([
        409,
        'SIN_COBRO_POR_PAGAR',
      ]);
      expect(error(await perdonar(c))).toEqual([409, 'NADA_POR_PERDONAR']);
      expect(error(await proponer(c.arreglo))).toEqual([
        409,
        'YA_HAY_UN_COBRO',
      ]);
    } finally {
      e = quien;
    }
  });

  it('no se perdona lo que no se debe, lo que tiene un pago por revisar ni lo que está en un acuerdo', async () => {
    const propuesta = await conPropuesta();
    expect(error(await perdonar(propuesta))).toEqual([
      409,
      'NADA_POR_PERDONAR',
    ]);
    const pagado = await conCobro();
    await anotar(pagado, TOTAL).expect(201);
    expect(error(await perdonar(pagado))).toEqual([409, 'NADA_POR_PERDONAR']);

    const c = await conCobro();
    const medios: Record<string, string>[] = [{}, { medio: 'EFECTIVO' }];
    for (const datos of medios) {
      const pago = idDe(await reportar(c, 50_000, datos).expect(201));
      const r = await perdonar(c);
      expect(error(r)).toEqual([409, 'PAGO_POR_REVISAR']);
      expect(r.body).toMatchObject({ detalles: { pago_id: pago } });
      await e.patch(`/pagos/${pago}/rechazar`, {}).expect(200);
    }

    const acuerdos = `/contratos/${c.v.id}/acuerdos`;
    const plan = {
      cubre: [{ concepto: 'ARREGLO', cobro_arreglo_id: c.cobro }],
      iguales: { cantidad: 2, primera: enDias(5) },
    };
    const acuerdo = idDe(
      await e.post(`/inquilino${acuerdos}`, plan, c.v.inquilino).expect(201),
    );
    await e
      .post(`${acuerdos}/${acuerdo}/aceptar`, { entiendo: true })
      .expect(200);
    expect(error(await perdonar(c))).toEqual([409, 'COBRO_EN_ACUERDO']);
    const [antes] = await otrosCobros(c);
    expect(antes).toMatchObject({ pagado: 0, pendiente: TOTAL });

    // Una propuesta sin aceptar no lo impide; después ya no hay qué acordar.
    const otro = await conCobro();
    const rutaOtro = `/contratos/${otro.v.id}/acuerdos`;
    const sinAceptar = idDe(
      await e
        .post(
          `/inquilino${rutaOtro}`,
          {
            ...plan,
            cubre: [{ concepto: 'ARREGLO', cobro_arreglo_id: otro.cobro }],
          },
          otro.v.inquilino,
        )
        .expect(201),
    );
    await perdonar(otro).expect(200);
    expect(
      error(
        await e.post(`${rutaOtro}/${sinAceptar}/aceptar`, { entiendo: true }),
      ),
    ).toEqual([409, 'DEUDA_CAMBIO']);
  });

  it('lo que ya abonaron las cuotas de un acuerdo que se dejó cuenta como pagado', async () => {
    const c = await conCobro();
    const acuerdos = `/contratos/${c.v.id}/acuerdos`;
    const id = idDe(
      await e
        .post(
          `/inquilino${acuerdos}`,
          {
            cubre: [{ concepto: 'ARREGLO', cobro_arreglo_id: c.cobro }],
            iguales: { cantidad: 2, primera: enDias(5) },
          },
          c.v.inquilino,
        )
        .expect(201),
    );
    const { cuotas } = (
      await e.post(`${acuerdos}/${id}/aceptar`, { entiendo: true }).expect(200)
    ).body as { cuotas: { id: string; valor_centavos: number }[] };
    const pago = idDe(
      await e
        .post(`/contratos/${c.v.id}/pagos`, {
          fecha: enDias(0),
          medio: 'EFECTIVO',
          concepto: 'CUOTA_ACUERDO',
          cuota_id: cuotas[0].id,
          monto_centavos: cuotas[0].valor_centavos,
        })
        .expect(201),
    );
    await e.post(`${acuerdos}/${id}/terminar`).expect(200);
    await e
      .post(
        `/inquilino${acuerdos}/${id}/terminar/respuesta`,
        { respuesta: 'ACEPTO' },
        c.v.inquilino,
      )
      .expect(200);
    await perdonar(c).expect(200);
    expect(await ver(c)).toMatchObject({
      estado: 'PERDONADO',
      pagado_centavos: 150_000,
      perdonado_centavos: 150_000,
    });
    // Anular esa cuota devuelve a deber solo lo que había pagado.
    await anular(pago).expect(200);
    expect(await otrosCobros(c)).toMatchObject([
      { total: TOTAL, pagado: 0, perdonado: 150_000, pendiente: 150_000 },
    ]);
  });

  it('perdonar y pagar a la vez: gana uno, y pagado + perdonado = total', async () => {
    for (let i = 0; i < 4; i += 1) {
      const c = await conCobro();
      const respuestas = await Promise.all(
        i % 2
          ? [perdonar(c), anotar(c, TOTAL)]
          : [anotar(c, TOTAL), perdonar(c)],
      );
      expect(respuestas.map((r) => r.status).sort()).not.toContain(500);
      expect(respuestas.filter((r) => r.status < 300)).toHaveLength(1);
      const final = await ver(c);
      expect(final.pagado_centavos + final.perdonado_centavos).toBe(TOTAL);
      expect(final.pendiente_centavos).toBe(0);
    }
    // Un abono sí cabe antes de perdonar: entonces se perdona solo el resto.
    const c = await conCobro();
    await Promise.all([anotar(c, 100_000), perdonar(c)]);
    const final = await ver(c);
    expect(final.estado).toBe('PERDONADO');
    expect(final.pagado_centavos + final.perdonado_centavos).toBe(TOTAL);
  });

  it('perdonar compite con reportar, aprobar, acordar y con sí mismo', async () => {
    const reporte = await conCobro();
    const [r1, p1] = await Promise.all([
      reportar(reporte, 100_000),
      perdonar(reporte),
    ]);
    expect([r1.status, p1.status].sort()).toEqual([200, 409]);

    const c = await conCobro();
    const pago = idDe(await reportar(c, 100_000).expect(201));
    const [r2, p2] = await Promise.all([
      e.patch(`/pagos/${pago}/aprobar`),
      perdonar(c),
    ]);
    expect(r2.status).toBe(200);
    if (p2.status !== 200) {
      expect(error(p2)).toEqual([409, 'PAGO_POR_REVISAR']);
      await perdonar(c).expect(200);
    }
    expect(await ver(c)).toMatchObject({
      estado: 'PERDONADO',
      pagado_centavos: 100_000,
      perdonado_centavos: 200_000,
    });

    const a = await conCobro();
    const acuerdos = `/contratos/${a.v.id}/acuerdos`;
    const id = idDe(
      await e
        .post(
          `/inquilino${acuerdos}`,
          {
            cubre: [{ concepto: 'ARREGLO', cobro_arreglo_id: a.cobro }],
            iguales: { cantidad: 2, primera: enDias(5) },
          },
          a.v.inquilino,
        )
        .expect(201),
    );
    const cruce = await Promise.all([
      e.post(`${acuerdos}/${id}/aceptar`, { entiendo: true }),
      perdonar(a),
    ]);
    expect(cruce.map((r) => r.status).sort()).toEqual([200, 409]);

    const doble = await conCobro();
    const dos = await Promise.all([perdonar(doble), perdonar(doble)]);
    expect(dos.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await prisma.hecho.count({
        where: { contrato_id: doble.v.id, tipo: 'COBRO_ARREGLO_PERDONADO' },
      }),
    ).toBe(1);
  });

  it('si después se anula un pago, se debe solo ese valor: lo perdonado sigue perdonado', async () => {
    const c = await conCobro();
    const pago = idDe(await anotar(c, 100_000).expect(201));
    await perdonar(c).expect(200);
    await anular(pago).expect(200);
    const abierto = await ver(c);
    expect(abierto).toMatchObject({
      estado: 'ACEPTADO',
      pagado_centavos: 0,
      perdonado_centavos: 200_000,
      pendiente_centavos: 100_000,
    });
    cuadra(abierto);
    expect(await otrosCobros(c)).toMatchObject([
      { total: TOTAL, pagado: 0, perdonado: 200_000, pendiente: 100_000 },
    ]);
    // Se puede volver a anotar bien, y nunca más de lo que falta.
    expect(error(await anotar(c, 100_001))).toEqual([409, 'SUPERA_EL_COBRO']);
    await anotar(c, 40_000).expect(201);
    await perdonar(c).expect(200);
    const final = await ver(c);
    expect(final).toMatchObject({
      estado: 'PERDONADO',
      pagado_centavos: 40_000,
      perdonado_centavos: 260_000,
    });
    cuadra(final);
  });

  it('anular otro pago del contrato no cambia un cobro perdonado', async () => {
    const c = await conCobro();
    const canon = idDe(
      await e
        .post(`/contratos/${c.v.id}/pagos`, {
          fecha: enDias(0),
          medio: 'TRANSFERENCIA',
          periodo: primerDiaDelMes(),
          monto_centavos: CANON,
        })
        .expect(201),
    );
    await perdonar(c).expect(200);
    await anular(canon).expect(200);
    expect(await ver(c)).toMatchObject({
      estado: 'PERDONADO',
      perdonado_centavos: TOTAL,
      pendiente_centavos: 0,
    });
  });

  it('«sí lo recibí» después de perdonar: esa plata pasa de perdonada a pagada', async () => {
    const c = await conCobro();
    const pago = idDe(
      await reportar(c, 100_000, { medio: 'EFECTIVO' }).expect(201),
    );
    await e
      .patch(`/pagos/${pago}/rechazar`, { motivo: 'EFECTIVO_NO_RECIBIDO' })
      .expect(200);
    await perdonar(c).expect(200);
    await e
      .post(`/pagos/${pago}/desacuerdo/resolver`, {
        resolucion: 'SI_LO_RECIBI',
      })
      .expect(200);
    const final = await ver(c);
    expect(final).toMatchObject({
      pagado_centavos: 100_000,
      perdonado_centavos: 200_000,
      pendiente_centavos: 0,
    });
  });

  it('perdonar no cambia la huella del mes en que se aceptó el cobro', async () => {
    const c = await conCobro({ cuentas_desde: primerDiaDelMes(-1) });
    await anotar(c, 100_000).expect(201);
    await prisma.cobroArreglo.update({
      where: { id: c.cobro },
      data: { cerrado_en: new Date(`${primerDiaDelMes(-1)}T15:00:00Z`) },
    });
    const cierre = async () =>
      (
        await e
          .get(
            `/contratos/${c.v.id}/meses/${primerDiaDelMes(-1).slice(0, 7)}/cierre`,
          )
          .expect(200)
      ).body as { huella: string; cobros: unknown[] };
    const antes = await cierre();
    expect(antes.cobros).toHaveLength(1);
    await perdonar(c).expect(200);
    expect(await cierre()).toEqual(antes);
  });
});
