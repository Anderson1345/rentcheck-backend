import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

interface Totales {
  recibido_centavos: number;
  gastado_centavos: number;
  quedo_centavos: number;
}
interface Resumen extends Totales {
  anio: number;
  hasta: string;
  por_categoria: { categoria: string; gastado_centavos: number }[];
  por_inmueble: (Totales & { inmueble_id: string })[];
  por_mes: (Totales & { mes: string })[];
  arreglos: {
    gastado_centavos: number;
    sin_costo: number;
    sin_fecha: number;
    con_costo: {
      solicitud_id: string;
      dia: string;
      costo_centavos: number;
      descontado_centavos: number;
      pagado_por_inquilino_centavos: number;
      gastado_centavos: number;
    }[];
  };
}
interface Panel {
  anio: {
    anio: number;
    total_actual_centavos: number;
    meses: { mes: string; actual_centavos: number }[];
  };
  por_inmueble: { inmueble_id: string; ingresos_anio_centavos: number }[];
  ultimos_12_meses: {
    mes: string;
    actual_centavos: number;
    anterior_centavos: number;
    por_inmueble: { inmueble_id: string; ingresos_centavos: number }[];
  }[];
}
interface Cobro {
  id: string;
  sentido: string;
  estado: string;
  descuentos: { valor_centavos: number; quitado: boolean }[];
}

const CANON = 1_000_000;
const COSTO = 300_000;
const ANIO = Number(enDias(0).slice(0, 4));
const suma = (valores: number[]) => valores.reduce((a, b) => a + b, 0);

describe('El resumen del año (BK4 J2)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;

  beforeAll(async () => {
    ({ app, prisma, cerrar } = await levantarApp());
  });
  beforeEach(async () => {
    e = await Escenario.crear(app);
  });
  afterAll(() => cerrar());

  const arriendo = async (meses = 3) => {
    const v = await e.existenteVinculado({
      cuentas_desde: primerDiaDelMes(-meses),
    });
    const { inmueble_id } = await prisma.unidad.findUniqueOrThrow({
      where: { id: v.contrato.unidad.id },
    });
    return { ...v, inmueble: inmueble_id };
  };
  const resumen = async (anio = ANIO): Promise<Resumen> =>
    (await e.get(`/gastos/resumen?anio=${anio}`).expect(200)).body as Resumen;
  const todosLosAnios = async () =>
    Promise.all([ANIO - 2, ANIO - 1, ANIO].map(resumen));
  const totales = async () => {
    const anios = await todosLosAnios();
    return {
      recibido: suma(anios.map((r) => r.recibido_centavos)),
      gastado: suma(anios.map((r) => r.gastado_centavos)),
      quedo: suma(anios.map((r) => r.quedo_centavos)),
    };
  };
  const panel = async () =>
    (await e.get('/arrendadores/panel').expect(200)).body as Panel;
  /** Un arreglo que ya quedó, anotado por quien arrienda. */
  const arreglo = async (
    v: Vinculado,
    costo_centavos: number | null = COSTO,
    resuelta_el = enDias(0),
  ) =>
    idDe(
      await e
        .post(`/contratos/${v.id}/arreglos`, {
          descripcion: 'Se cambió la chapa de la puerta',
          titulo: 'Chapa',
          costo_centavos,
          resuelta_el,
        })
        .expect(201),
    );
  const ultimoCobro = (r: { body: unknown }) =>
    (r.body as { cobros: Cobro[] }).cobros.at(-1)!;
  const proponer = async (id: string, valor_centavos: number) =>
    ultimoCobro(
      await e
        .post(`/solicitudes-mantenimiento/${id}/cobros`, {
          valor_centavos,
          motivo: 'Fue un golpe',
        })
        .expect(201),
    ).id;
  const aceptar = (v: Vinculado, id: string, cobro: string) =>
    e
      .post(
        `/inquilino/solicitudes/${id}/cobros/${cobro}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      )
      .expect(200);
  const cobrado = async (v: Vinculado, id: string, valor: number) => {
    const cobro = await proponer(id, valor);
    await aceptar(v, id, cobro);
    return cobro;
  };
  /** Lo pagó quien vive ahí y quien arrienda acepta descontarlo. */
  const descontado = async (v: Vinculado, id: string, valor: number) => {
    const { id: cobro } = ultimoCobro(
      await e
        .subir(`/inquilino/solicitudes/${id}/cobros`, v.inquilino)
        .field('valor_centavos', String(valor))
        .attach('factura', archivoDePrueba('pdf', 'factura'), {
          filename: 'f.pdf',
          contentType: 'application/pdf',
        })
        .expect(201),
    );
    await e
      .post(`/solicitudes-mantenimiento/${id}/cobros/${cobro}/respuesta`, {
        respuesta: 'ACEPTO',
      })
      .expect(200);
    return cobro;
  };
  /** Los dos acuerdan no descontar lo que falta. Devuelve cuánto se quitó, o null si ya no había nada. */
  const quitarDescuento = async (v: Vinculado, id: string, cobro: string) => {
    const ruta = `cobros/${cobro}/quitar-descuento`;
    const pedido = await e.post(`/solicitudes-mantenimiento/${id}/${ruta}`);
    if (pedido.status !== 200) return null;
    const r = await e
      .post(
        `/inquilino/solicitudes/${id}/${ruta}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    const { descuentos } = (r.body as { cobros: Cobro[] }).cobros.find(
      (c) => c.id === cobro,
    )!;
    return suma(
      descuentos.filter((d) => d.quitado).map((d) => d.valor_centavos),
    );
  };
  const pagar = (v: Vinculado, datos: object) =>
    e.post(`/contratos/${v.id}/pagos`, {
      fecha: enDias(0),
      medio: 'TRANSFERENCIA',
      confirmar_duplicado: true,
      ...datos,
    });
  const pagarArreglo = (
    v: Vinculado,
    cobro_arreglo_id: string,
    monto_centavos: number,
    fecha = enDias(0),
  ) =>
    pagar(v, { concepto: 'ARREGLO', cobro_arreglo_id, monto_centavos, fecha });
  /** Un acuerdo por lo que falta de un cobro, en dos cuotas. */
  const enCuotas = async (v: Vinculado, cobro_arreglo_id: string) => {
    const ruta = `/contratos/${v.id}/acuerdos`;
    const acuerdo = idDe(
      await e
        .post(
          `/inquilino${ruta}`,
          {
            cubre: [{ concepto: 'ARREGLO', cobro_arreglo_id }],
            iguales: { cantidad: 2, primera: enDias(5) },
          },
          v.inquilino,
        )
        .expect(201),
    );
    const { cuotas } = (
      await e.post(`${ruta}/${acuerdo}/aceptar`, { entiendo: true }).expect(200)
    ).body as { cuotas: { id: string; valor_centavos: number }[] };
    return cuotas;
  };
  const anotar = (inmueble_id: string, datos: Record<string, unknown> = {}) =>
    e.post('/gastos', {
      inmueble_id,
      categoria: 'PREDIAL',
      en_que: 'Predial',
      valor_centavos: 90_000,
      dia: enDias(0),
      ...datos,
    });
  const error = (r: { status: number; body: unknown }) => [
    r.status,
    (r.body as { codigo?: string }).codigo,
  ];

  /** Recibido = Ingresos, mes por mes y por inmueble, en los 24 meses que muestra el Panel; y todo cuadra. */
  const exigirQueCuadre = async () => {
    const [anios, ingresos] = await Promise.all([todosLosAnios(), panel()]);
    for (const r of anios) {
      expect(r.quedo_centavos).toBe(r.recibido_centavos - r.gastado_centavos);
      for (const partes of [r.por_inmueble, r.por_mes] as Totales[][]) {
        for (const campo of [
          'recibido_centavos',
          'gastado_centavos',
          'quedo_centavos',
        ] as const) {
          expect(suma(partes.map((p) => p[campo]))).toBe(r[campo]);
        }
      }
      expect(suma(r.por_categoria.map((c) => c.gastado_centavos))).toBe(
        r.gastado_centavos,
      );
      for (const a of r.arreglos.con_costo) {
        expect(a.gastado_centavos).toBeGreaterThanOrEqual(0);
      }
    }
    const actual = anios[2];
    expect(actual.recibido_centavos).toBe(ingresos.anio.total_actual_centavos);
    expect(
      new Map(
        actual.por_inmueble.map((i) => [i.inmueble_id, i.recibido_centavos]),
      ),
    ).toEqual(
      new Map(
        ingresos.por_inmueble.map((i) => [
          i.inmueble_id,
          i.ingresos_anio_centavos,
        ]),
      ),
    );
    const porMes = new Map(
      anios.flatMap((r) => r.por_mes.map((m) => [m.mes, m.recibido_centavos])),
    );
    for (const m of ingresos.ultimos_12_meses) {
      const [anio, mes] = m.mes.split('-');
      expect([m.mes, porMes.get(m.mes)]).toEqual([m.mes, m.actual_centavos]);
      expect(porMes.get(`${Number(anio) - 1}-${mes}`)).toBe(
        m.anterior_centavos,
      );
    }
    return anios;
  };

  it('quien vive ahí paga una parte: entra en lo recibido y el arreglo suma todo lo que costó, sin contarla dos veces', async () => {
    const v = await arriendo();
    const id = await arreglo(v);
    expect(await totales()).toEqual({
      recibido: 0,
      gastado: COSTO,
      quedo: -COSTO,
    });
    const cobro = await cobrado(v, id, 200_000);
    expect((await totales()).gastado).toBe(COSTO);
    // Una parte este año y otra el año pasado: cada peso queda en su año.
    await pagarArreglo(v, cobro, 50_000).expect(201);
    const pago = idDe(
      await pagarArreglo(v, cobro, 30_000, `${ANIO - 1}-12-31`).expect(201),
    );
    expect(await resumen()).toMatchObject({
      recibido_centavos: 50_000,
      gastado_centavos: COSTO,
      quedo_centavos: 50_000 - COSTO,
      arreglos: {
        con_costo: [
          {
            solicitud_id: id,
            costo_centavos: COSTO,
            descontado_centavos: 0,
            pagado_por_inquilino_centavos: 80_000,
            gastado_centavos: COSTO,
          },
        ],
      },
    });
    expect(await resumen(ANIO - 1)).toMatchObject({
      recibido_centavos: 30_000,
      gastado_centavos: 0,
      quedo_centavos: 30_000,
    });
    // Lo que falta se pone en cuotas, se paga una y lo demás no cambia nada.
    const [cuota] = await enCuotas(v, cobro);
    await pagar(v, {
      concepto: 'CUOTA_ACUERDO',
      cuota_id: cuota.id,
      monto_centavos: cuota.valor_centavos,
    }).expect(201);
    expect(await totales()).toEqual({
      recibido: 80_000 + cuota.valor_centavos,
      gastado: COSTO,
      quedo: 80_000 + cuota.valor_centavos - COSTO,
    });
    await e
      .post(`/pagos/${pago}/anular`, { motivo: 'VALOR_EQUIVOCADO' })
      .expect(200);
    expect(await totales()).toMatchObject({
      recibido: 50_000 + cuota.valor_centavos,
      gastado: COSTO,
    });
    await exigirQueCuadre();
  });

  it('perdonar, retirar o no aceptar un cobro no cambia lo que costó', async () => {
    const v = await arriendo();
    const perdonado = await arreglo(v);
    const cobro = await cobrado(v, perdonado, 200_000);
    await pagarArreglo(v, cobro, 50_000).expect(201);
    await e
      .post(
        `/solicitudes-mantenimiento/${perdonado}/cobros/${cobro}/perdonar`,
        { entiendo: true },
      )
      .expect(200);
    const retirado = await arreglo(v);
    await e
      .post(
        `/solicitudes-mantenimiento/${retirado}/cobros/${await proponer(retirado, 100_000)}/retirar`,
      )
      .expect(200);
    const negado = await arreglo(v);
    await e
      .post(
        `/inquilino/solicitudes/${negado}/cobros/${await proponer(negado, 100_000)}/respuesta`,
        { respuesta: 'NO_ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    expect(await totales()).toEqual({
      recibido: 50_000,
      gastado: 3 * COSTO,
      quedo: 50_000 - 3 * COSTO,
    });
    await exigirQueCuadre();
  });

  it('lo que pagó quien vive ahí y se le descuenta no suma: ya bajó lo recibido', async () => {
    const v = await arriendo();
    // El tope es el 30 % de cada mes: uno parte en un mes y sigue en los siguientes.
    const entero = await arreglo(v, 600_000);
    await descontado(v, entero, 600_000);
    const parte = await arreglo(v, COSTO);
    await descontado(v, parte, 100_000);
    const { con_costo } = (await resumen()).arreglos;
    const de = (id: string) => con_costo.find((a) => a.solicitud_id === id);
    expect(de(entero)).toMatchObject({
      descontado_centavos: 600_000,
      gastado_centavos: 0,
    });
    expect(de(parte)).toMatchObject({
      descontado_centavos: 100_000,
      gastado_centavos: 200_000,
    });
    // Paga el mes con lo que queda: entran 700.000 y el descuento no aparece otra vez como gasto.
    await pagar(v, {
      periodo: primerDiaDelMes(-3),
      monto_centavos: 700_000,
    }).expect(201);
    expect(await totales()).toEqual({
      recibido: 700_000,
      gastado: 200_000,
      quedo: 500_000,
    });
    await exigirQueCuadre();
  });

  it('un descuento quitado a mitad, o que el contrato no alcanzó, lo pone quien arrienda', async () => {
    const v = await arriendo();
    const id = await arreglo(v, 2_400_000);
    const cobro = await descontado(v, id, 2_400_000);
    expect((await totales()).gastado).toBe(0);
    const quitado = await quitarDescuento(v, id, cobro);
    expect(quitado).toBeGreaterThan(0);
    expect(quitado).toBeLessThan(2_400_000);
    expect((await totales()).gastado).toBe(quitado);

    const otro = await arriendo();
    const largo = await arreglo(otro, 2_400_000);
    await descontado(otro, largo, 2_400_000);
    expect((await totales()).gastado).toBe(quitado);
    await prisma.contrato.update({
      where: { id: otro.id },
      data: { estado: 'VENCIDO', fecha_fin: new Date(enDias(-1)) },
    });
    const { saldo_a_favor_centavos } = (
      await e.get(`/contratos/${otro.id}/estado-cuenta`).expect(200)
    ).body as { saldo_a_favor_centavos: number };
    expect(saldo_a_favor_centavos).toBeGreaterThan(0);
    expect((await totales()).gastado).toBe(quitado! + saldo_a_favor_centavos);
    await exigirQueCuadre();
  });

  it('cuenta cuándo quedó resuelto: uno abierto o sin costo no suma, uno reabierto deja de sumar', async () => {
    const v = await arriendo();
    await Promise.all([1, 2, 3].map(() => arreglo(v, null)));
    await arreglo(v, 0);
    const id = await arreglo(v, COSTO, `${ANIO - 1}-12-31`);
    await e
      .post(`/contratos/${v.id}/arreglos`, {
        descripcion: 'Sin terminar',
        costo_centavos: 70_000,
      })
      .expect(201);
    expect((await resumen()).arreglos).toMatchObject({
      sin_costo: 3,
      sin_fecha: 0,
      gastado_centavos: 0,
      con_costo: [{ costo_centavos: 0 }],
    });
    expect((await resumen(ANIO - 1)).por_mes[11]).toMatchObject({
      mes: `${ANIO - 1}-12`,
      gastado_centavos: COSTO,
    });
    await e
      .post(
        `/inquilino/solicitudes/${id}/respuesta`,
        { respuesta: 'SIGUE_DANADO', texto: 'Otra vez' },
        v.inquilino,
      )
      .expect(200);
    expect((await totales()).gastado).toBe(0);
    await e
      .patch(`/solicitudes-mantenimiento/${id}/estado`, { estado: 'RESUELTO' })
      .expect(200);
    expect((await resumen(ANIO - 1)).gastado_centavos).toBe(0);
    expect((await resumen()).gastado_centavos).toBe(COSTO);

    // La noche del 31 en Bogotá ya es enero en UTC: sigue siendo del año que termina.
    await prisma.solicitudMantenimiento.update({
      where: { id },
      data: { resuelta_en: new Date(`${ANIO}-01-01T03:00:00Z`) },
    });
    expect((await resumen(ANIO - 1)).gastado_centavos).toBe(COSTO);
    await prisma.solicitudMantenimiento.update({
      where: { id },
      data: { resuelta_en: new Date(`${ANIO}-01-01T05:00:00Z`) },
    });
    expect((await resumen()).por_mes[0].gastado_centavos).toBe(COSTO);

    // Uno de antes de que se guardara el día no es de ningún año, y se dice.
    await prisma.solicitudMantenimiento.update({
      where: { id },
      data: { resuelta_en: null },
    });
    expect((await totales()).gastado).toBe(0);
    expect((await resumen()).arreglos.sin_fecha).toBe(1);
  });

  it('avisa si se anota a mano un arreglo que ya se suma solo, también al corregir', async () => {
    const v = await arriendo();
    const id = await arreglo(v);
    await descontado(v, id, 100_000);
    const mano = (valor_centavos: number, datos: object = {}) =>
      anotar(v.inmueble, { categoria: 'ARREGLO', valor_centavos, ...datos });
    for (const valor of [COSTO, 200_000]) {
      const r = await mano(valor);
      expect(error(r)).toEqual([409, 'POSIBLE_GASTO_REPETIDO']);
      expect(r.body).toMatchObject({
        detalles: {
          solicitud_id: id,
          costo_centavos: COSTO,
          gastado_centavos: 200_000,
        },
      });
    }
    // Lo que le quedó costando después de lo que le pagaron también se parece.
    await pagarArreglo(v, await cobrado(v, id, 50_000), 50_000).expect(201);
    expect(error(await mano(150_000))).toEqual([409, 'POSIBLE_GASTO_REPETIDO']);

    const otro = await arriendo();
    await mano(COSTO + 1).expect(201);
    await mano(COSTO, { categoria: 'MEJORA' }).expect(201);
    await mano(COSTO, { dia: enDias(-40) }).expect(201);
    await anotar(otro.inmueble, {
      categoria: 'ARREGLO',
      valor_centavos: COSTO,
    }).expect(201);
    const antes = (await totales()).gastado;

    // Confirmado, sirve con la misma clave que dio el 409.
    const conClave = (cuerpo: object) =>
      mano(COSTO, cuerpo).set('Idempotency-Key', 'repetido-confirmado');
    expect(error(await conClave({}))).toEqual([409, 'POSIBLE_GASTO_REPETIDO']);
    const gasto = idDe(
      await conClave({ confirmar_repetido: true }).expect(201),
    );
    expect((await totales()).gastado).toBe(antes + COSTO);
    // Cambiarle el texto no vuelve a preguntar.
    await e.patch(`/gastos/${gasto}`, { en_que: 'Otra chapa' }).expect(200);

    const ajeno = idDe(await mano(123, { dia: enDias(-40) }).expect(201));
    await e.patch(`/gastos/${ajeno}`, { valor_centavos: COSTO }).expect(200);
    expect(
      error(await e.patch(`/gastos/${ajeno}`, { dia: enDias(0) })),
    ).toEqual([409, 'POSIBLE_GASTO_REPETIDO']);
    await e
      .patch(`/gastos/${ajeno}`, { dia: enDias(0), confirmar_repetido: true })
      .expect(200);
  });

  it('anotar, corregir y anular un gasto no cambia ninguna cuenta (R21)', async () => {
    const v = await arriendo();
    const cobro = await cobrado(v, await arreglo(v), 100_000);
    await pagarArreglo(v, cobro, 40_000).expect(201);
    const todo = async () => {
      const respuestas = await Promise.all([
        e.get('/arrendadores/panel'),
        e.get(`/contratos/${v.id}`),
        e.get(`/contratos/${v.id}/estado-cuenta`),
        e.get(`/contratos/${v.id}/historia`),
        e.get(`/contratos/${v.id}/acuerdos`),
        e.get(`/contratos/${v.id}/paz-y-salvo/vista-previa`),
        e.get(`/inquilino/contratos/${v.id}/estado-cuenta`, v.inquilino),
        e.get('/inquilino/contratos', v.inquilino),
      ]);
      for (const r of respuestas) expect(r.status).toBe(200);
      return respuestas.map((r) => r.body as unknown);
    };
    const antes = await todo();
    const avisos = await prisma.alerta.count();
    const { recibido_centavos } = await resumen();
    const id = idDe(
      await anotar(v.inmueble, {
        unidad_id: v.contrato.unidad.id,
      }).expect(201),
    );
    expect(await todo()).toEqual(antes);
    await e.patch(`/gastos/${id}`, { valor_centavos: 5_000_000 }).expect(200);
    expect(await todo()).toEqual(antes);
    await e.post(`/gastos/${id}/anular`, { motivo: 'No era' }).expect(200);
    expect(await todo()).toEqual(antes);
    expect((await resumen()).recibido_centavos).toBe(recibido_centavos);
    expect(await prisma.alerta.count()).toBe(avisos);
  });

  it('el año se valida y uno que no ha llegado no existe', async () => {
    expect(await resumen(ANIO)).toEqual(
      (await e.get('/gastos/resumen').expect(200)).body,
    );
    for (const formato of ['', '/pdf', '/csv']) {
      const ruta = `/gastos/resumen${formato}`;
      expect(error(await e.get(`${ruta}?anio=${ANIO + 1}`))).toEqual([
        400,
        'ANIO_FUTURO',
      ]);
      expect(error(await e.get(`${ruta}?anio=99`))).toEqual([
        400,
        'VALIDACION',
      ]);
    }
  });

  const binario = (ruta: string) =>
    e
      .get(ruta)
      .buffer(true)
      .parse((res, listo) => {
        const partes: Buffer[] = [];
        res.on('data', (p: Buffer) => partes.push(p));
        res.on('end', () => listo(null, Buffer.concat(partes)));
      })
      .expect(200);

  it('el PDF y el CSV dicen lo mismo que el resumen', async () => {
    const v = await arriendo();
    await arreglo(v);
    await arreglo(v, null);
    await pagar(v, {
      periodo: primerDiaDelMes(-3),
      monto_centavos: CANON,
    }).expect(201);
    await anotar(v.inmueble, { en_que: '=HYPERLINK("http://x";"Ver")' }).expect(
      201,
    );
    await anotar(v.inmueble, {
      en_que: 'Cubierta; "nueva"',
      categoria: 'MEJORA',
      valor_centavos: 123_450_050,
    }).expect(201);
    const anulado = idDe(
      await anotar(v.inmueble, { en_que: 'Equivocado' }).expect(201),
    );
    await e.post(`/gastos/${anulado}/anular`, { motivo: 'x' }).expect(200);
    const r = await resumen();
    expect(r.quedo_centavos).toBeLessThan(0);

    const pdf = await binario('/gastos/resumen/pdf');
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe(
      `attachment; filename="gastos-${ANIO}.pdf"`,
    );
    const texto = textoVisibleDelPdf(pdf.body as Buffer);
    for (const parte of [
      'No es una declaración de impuestos',
      'resumen de lo anotado en RentCheck',
      '1 arreglo sin costo anotado',
      'Arreglo: Chapa',
      '-$1.228.400,5',
    ]) {
      expect(texto).toContain(parte);
    }
    expect(texto).not.toContain('Equivocado');

    const csv = await binario('/gastos/resumen/csv');
    expect(csv.headers['content-type']).toBe('text/csv; charset=utf-8');
    const bytes = csv.body as Buffer;
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const filas = bytes.toString('utf8').trimEnd().split('\r\n');
    const total = filas.at(-1)!;
    expect(total).toBe(
      `Total de ${ANIO};;;;;;${r.recibido_centavos / 100};${String(r.gastado_centavos / 100).replace('.', ',')}0;${String(r.quedo_centavos / 100).replace('.', ',')}0`,
    );
    expect(total).toMatch(/;-\d/);
    expect(bytes.toString('utf8')).toContain(
      '"\'=HYPERLINK(""http://x"";""Ver"")"',
    );
    expect(bytes.toString('utf8')).toContain('"Cubierta; ""nueva"""');
    expect(bytes.toString('utf8')).not.toContain('Equivocado');
    // La suma de las filas es el total.
    const quedo = filas
      .slice(1, -1)
      .map((f) => Number(f.split(';').at(-1)!.replace(',', '.')));
    expect(Math.round(suma(quedo) * 100)).toBe(r.quedo_centavos);
  });

  it('con 2.000 gastos responde sin una consulta por gasto', async () => {
    const v = await arriendo();
    await prisma.gasto.createMany({
      data: Array.from({ length: 2000 }, (_, i) => ({
        arrendador_id: e.arrendadorId,
        inmueble_id: v.inmueble,
        categoria: 'MEJORA' as const,
        en_que: `Mejora número ${i} con un texto de largo normal`,
        valor_centavos: 1000 + i,
        dia: new Date(
          `${ANIO - 1}-${String((i % 12) + 1).padStart(2, '0')}-15`,
        ),
      })),
    });
    const r = await resumen(ANIO - 1);
    expect(r.gastado_centavos).toBe(2000 * 1000 + (1999 * 2000) / 2);
    const pdf = (await binario(`/gastos/resumen/pdf?anio=${ANIO - 1}`))
      .body as Buffer;
    expect(textoVisibleDelPdf(pdf)).toContain('Mejora número 1999');
    expect(pdf.length).toBeLessThan(2_000_000);
    const csv = (await binario(`/gastos/resumen/csv?anio=${ANIO - 1}`))
      .body as Buffer;
    expect(csv.toString('utf8').split('\r\n')).toHaveLength(2000 + 3);
  });

  /**
   * Un bolsillo llevado aparte, peso a peso: qué entró, qué salió, cuándo y de qué inmueble. No usa nada del servidor:
   * cuando quien vive ahí paga el arreglo, del bolsillo de quien arrienda no sale; cuando deja de descontarse, sí.
   */
  interface EnElBolsillo {
    inmueble: string;
    dia: string;
    entra: number;
    sale: number;
    categoria: string;
  }
  const congruencial = (semilla: number) => () => {
    semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0;
    return semilla / 2 ** 32;
  };

  it.each([11, 2026, 77_777])(
    'casos al azar: el resumen dice lo mismo que el bolsillo (semilla %i)',
    async (semilla) => {
      const azar = congruencial(semilla);
      const entre = (min: number, max: number) =>
        min + Math.floor(azar() * (max - min + 1));
      const uno = <T>(lista: T[]): T => lista[entre(0, lista.length - 1)];
      const pesos = (min: number, max: number) => entre(min, max) * 1000;
      const dia = () => enDias(-entre(0, 420));

      const bolsillo = new Map<string, EnElBolsillo>();
      const arriendos = [await arriendo(), await arriendo(), await arriendo()];
      type Arriendo = (typeof arriendos)[number];
      const pagos: string[] = [];
      const gastos: string[] = [];
      const arreglos: {
        id: string;
        v: Arriendo;
        costo: number;
        cobro?: string;
        descuento?: { cobro: string; valor: number };
      }[] = [];
      /** Las cuotas que faltan por pagar de cada contrato con acuerdo. */
      const cuotas = new Map<string, Awaited<ReturnType<typeof enCuotas>>>();

      const entro = (
        r: { status: number; body: unknown },
        v: Arriendo,
        valor: number,
        fecha: string,
      ) => {
        if (r.status !== 201) {
          expect(r.status).toBe(409);
          return;
        }
        pagos.push(idDe(r));
        bolsillo.set(idDe(r), {
          inmueble: v.inmueble,
          dia: fecha,
          entra: valor,
          sale: 0,
          categoria: '',
        });
      };
      const acciones: (() => Promise<void>)[] = [
        // El arriendo de un mes, entero o una parte, pagado en cualquier fecha.
        async () => {
          const v = uno(arriendos);
          const { periodos } = (
            await e.get(`/contratos/${v.id}/estado-cuenta`).expect(200)
          ).body as {
            periodos: {
              periodo: string;
              aPagarCentavos: number;
              montoAprobadoCentavos: number;
            }[];
          };
          const mes = periodos.find(
            (p) => p.montoAprobadoCentavos < p.aPagarCentavos,
          );
          if (!mes) return;
          const falta = mes.aPagarCentavos - mes.montoAprobadoCentavos;
          const valor = azar() < 0.3 ? Math.ceil(falta / 2) : falta;
          const fecha = dia();
          entro(
            await pagar(v, {
              periodo: mes.periodo.slice(0, 10),
              monto_centavos: valor,
              fecha,
            }),
            v,
            valor,
            fecha,
          );
        },
        async () => {
          const v = uno(arriendos);
          const costo = azar() < 0.2 ? null : pesos(100, 900);
          const fecha = dia();
          const id = await arreglo(v, costo, fecha);
          if (costo === null) return;
          arreglos.push({ id, v, costo });
          bolsillo.set(id, {
            inmueble: v.inmueble,
            dia: fecha,
            entra: 0,
            sale: costo,
            categoria: 'ARREGLO',
          });
        },
        async () => {
          const a = uno(arreglos.filter((x) => !x.cobro));
          if (!a) return;
          const valor = Math.ceil(a.costo * uno([0.3, 0.6, 1]));
          const cobro = await proponer(a.id, valor);
          const ruta = `/solicitudes-mantenimiento/${a.id}/cobros/${cobro}`;
          if (azar() < 0.2) {
            await e.post(`${ruta}/retirar`).expect(200);
            return;
          }
          await aceptar(a.v, a.id, cobro);
          a.cobro = cobro;
        },
        async () => {
          const a = uno(arreglos.filter((x) => x.cobro));
          if (!a) return;
          const valor = pesos(10, 200);
          const fecha = dia();
          entro(
            await pagarArreglo(a.v, a.cobro!, valor, fecha),
            a.v,
            valor,
            fecha,
          );
        },
        async () => {
          const a = uno(arreglos.filter((x) => x.cobro && !cuotas.has(x.v.id)));
          if (!a) return;
          const { otros_cobros } = (
            await e.get(`/contratos/${a.v.id}/estado-cuenta`).expect(200)
          ).body as {
            otros_cobros: { cobro_arreglo_id: string; pendiente: number }[];
          };
          if (!otros_cobros.some((c) => c.cobro_arreglo_id === a.cobro)) return;
          cuotas.set(a.v.id, await enCuotas(a.v, a.cobro!));
        },
        async () => {
          const v = uno(arriendos.filter((x) => cuotas.get(x.id)?.length));
          if (!v) return;
          const cuota = cuotas.get(v.id)!.shift()!;
          const fecha = dia();
          entro(
            await pagar(v, {
              concepto: 'CUOTA_ACUERDO',
              cuota_id: cuota.id,
              monto_centavos: cuota.valor_centavos,
              fecha,
            }),
            v,
            cuota.valor_centavos,
            fecha,
          );
        },
        async () => {
          const a = uno(arreglos.filter((x) => x.cobro));
          if (!a) return;
          const r = await e.post(
            `/solicitudes-mantenimiento/${a.id}/cobros/${a.cobro}/perdonar`,
            { entiendo: true },
          );
          expect([200, 409]).toContain(r.status);
        },
        async () => {
          const a = uno(arreglos.filter((x) => !x.descuento));
          if (!a) return;
          const valor = Math.ceil(a.costo * uno([0.25, 0.5, 1]));
          a.descuento = { cobro: await descontado(a.v, a.id, valor), valor };
          bolsillo.get(a.id)!.sale -= valor;
        },
        async () => {
          const a = uno(arreglos.filter((x) => x.descuento));
          if (!a) return;
          const quitado = await quitarDescuento(a.v, a.id, a.descuento!.cobro);
          if (quitado === null) return;
          bolsillo.get(a.id)!.sale += quitado;
          // Con todo quitado se puede volver a pedir.
          a.descuento =
            quitado === a.descuento!.valor ? undefined : a.descuento;
        },
        async () => {
          if (pagos.length === 0) return;
          const pago = uno(pagos);
          const r = await e.post(`/pagos/${pago}/anular`, {
            motivo: 'VALOR_EQUIVOCADO',
          });
          if (r.status === 200) bolsillo.delete(pago);
          else expect(r.status).toBe(409);
        },
        async () => {
          const a = uno(arreglos);
          if (!a) return;
          await e
            .post(
              `/inquilino/solicitudes/${a.id}/respuesta`,
              { respuesta: 'SIGUE_DANADO', texto: 'Sigue igual' },
              a.v.inquilino,
            )
            .expect(200);
          await e
            .patch(`/solicitudes-mantenimiento/${a.id}/estado`, {
              estado: 'RESUELTO',
            })
            .expect(200);
          bolsillo.get(a.id)!.dia = enDias(0);
        },
        async () => {
          const gasto = {
            inmueble: uno(arriendos).inmueble,
            dia: dia(),
            categoria: uno(['PREDIAL', 'ARREGLO', 'SERVICIOS', 'OTRO']),
            sale: pesos(1, 2000),
          };
          const id = idDe(
            await anotar(gasto.inmueble, {
              categoria: gasto.categoria,
              valor_centavos: gasto.sale,
              dia: gasto.dia,
              confirmar_repetido: true,
            }).expect(201),
          );
          gastos.push(id);
          bolsillo.set(id, { ...gasto, entra: 0 });
        },
        async () => {
          const id = uno(gastos.filter((g) => bolsillo.has(g)));
          if (!id) return;
          if (azar() < 0.4) {
            await e.post(`/gastos/${id}/anular`, { motivo: 'No' }).expect(200);
            bolsillo.delete(id);
            return;
          }
          const cambio = {
            inmueble: uno(arriendos).inmueble,
            dia: dia(),
            sale: pesos(1, 2000),
          };
          await e
            .patch(`/gastos/${id}`, {
              inmueble_id: cambio.inmueble,
              valor_centavos: cambio.sale,
              dia: cambio.dia,
              confirmar_repetido: true,
            })
            .expect(200);
          Object.assign(bolsillo.get(id)!, cambio);
        },
      ];

      const comparar = async () => {
        for (const r of await exigirQueCuadre()) {
          const suyos = [...bolsillo.values()].filter((b) =>
            b.dia.startsWith(String(r.anio)),
          );
          const esperado = (cuales: EnElBolsillo[]) => {
            const recibido = suma(cuales.map((b) => b.entra));
            const gastado = suma(cuales.map((b) => b.sale));
            return {
              recibido_centavos: recibido,
              gastado_centavos: gastado,
              quedo_centavos: recibido - gastado,
            };
          };
          expect(r).toMatchObject(esperado(suyos));
          for (const i of r.por_inmueble) {
            expect(i).toMatchObject(
              esperado(suyos.filter((b) => b.inmueble === i.inmueble_id)),
            );
          }
          for (const m of r.por_mes) {
            expect(m).toMatchObject(
              esperado(suyos.filter((b) => b.dia.startsWith(m.mes))),
            );
          }
          for (const c of r.por_categoria) {
            expect(c.gastado_centavos).toBe(
              suma(
                suyos
                  .filter((b) => b.categoria === c.categoria)
                  .map((b) => b.sale),
              ),
            );
          }
        }
      };
      // Al empezar hay de todo, y después sale lo que toque; lo que más se repite es pagar y arreglar.
      for (const cual of [0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 3]) {
        await acciones[cual]();
      }
      for (const accion of acciones) await accion();
      await comparar();
      for (let paso = 1; paso <= 80; paso += 1) {
        await acciones[
          azar() < 0.3 ? uno([0, 1, 2]) : entre(3, acciones.length - 1)
        ]();
        if (paso % 16 === 0) await comparar();
      }
      // Que de verdad haya pasado de todo.
      expect(pagos.length).toBeGreaterThan(10);
      expect(arreglos.length).toBeGreaterThan(5);
      expect(arreglos.some((a) => a.descuento)).toBe(true);
      expect(cuotas.size).toBeGreaterThan(0);
    },
    90_000,
  );
});
