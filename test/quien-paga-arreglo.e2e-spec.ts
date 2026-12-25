import { ENTRADAS_BASE_LEGAL } from '../src/base-legal';
import { archivoDePrueba } from './helpers/archivos.helper';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

const COSTO = 600_000;
const CANON = 1_000_000;

interface Cobro {
  id: string;
  sentido: string;
  estado: string;
  valor_centavos: number;
  costo_centavos: number | null;
  pagado_centavos: number;
  pendiente_centavos: number;
  quitar_pedido_por: string | null;
  descuentos: { periodo: string; valor_centavos: number; quitado: boolean }[];
}
interface Detalle {
  id: string;
  seguimientos: { autor: string; tipo: string }[];
  cobros: Cobro[];
}
interface Cuenta {
  estadoPago: string;
  periodos: {
    periodo: string;
    estado: string;
    canonVigenteCentavos: number;
    descuentoCentavos: number;
    aPagarCentavos: number;
    montoAprobadoCentavos: number;
  }[];
  otros_cobros: {
    cobro_arreglo_id: string;
    total: number;
    pagado: number;
    pendiente: number;
  }[];
  descuentos_por_venir: { periodo: string; valor_centavos: number }[];
  saldo_a_favor_centavos: number;
}

describe('Quién paga el arreglo (BK2 G3)', () => {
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

  const pedir = async (v: Vinculado): Promise<string> =>
    idDe(
      await e
        .subir('/solicitudes-mantenimiento', v.inquilino)
        .field('unidadId', v.contrato.unidad.id)
        .field('descripcion', 'Se dañó la chapa de la puerta')
        .field('urgencia', 'MEDIO')
        .expect(201),
    );
  /** Un arreglo que quien arrienda pagó, con su costo. */
  const conCosto = async (v: Vinculado): Promise<string> => {
    const id = await pedir(v);
    await e
      .patch(`/solicitudes-mantenimiento/${id}`, { costo_centavos: COSTO })
      .expect(200);
    return id;
  };
  const cobros = (id: string) => `/solicitudes-mantenimiento/${id}/cobros`;
  const suyos = (id: string) => `/inquilino/solicitudes/${id}/cobros`;
  const cobrar = (id: string, valor_centavos: number) =>
    e.post(cobros(id), { valor_centavos, motivo: 'Se dañó por un golpe' });
  const pedirDescuento = (v: Vinculado, id: string, valor: number) =>
    e
      .subir(suyos(id), v.inquilino)
      .field('valor_centavos', String(valor))
      .attach('factura', archivoDePrueba('pdf', 'factura'), {
        filename: 'f.pdf',
        contentType: 'application/pdf',
      });
  const ultimo = (r: { body: unknown }) =>
    (r.body as Detalle).cobros.at(-1) as Cobro;
  const codigoDe = (r: { body: unknown }) =>
    (r.body as { codigo: string }).codigo;
  const cuenta = async (v: Vinculado): Promise<Cuenta> => {
    const mia = (await e.get(`/contratos/${v.id}/estado-cuenta`).expect(200))
      .body as Cuenta;
    const suya = (
      await e
        .get(`/inquilino/contratos/${v.id}/estado-cuenta`, v.inquilino)
        .expect(200)
    ).body as Cuenta;
    // Los dos ven las mismas cifras.
    for (const campo of [
      'otros_cobros',
      'descuentos_por_venir',
      'saldo_a_favor_centavos',
    ] as const) {
      expect(suya[campo]).toEqual(mia[campo]);
    }
    return mia;
  };
  const anotar = (v: Vinculado, datos: object) =>
    e.post(`/contratos/${v.id}/pagos`, {
      fecha: enDias(0),
      medio: 'TRANSFERENCIA',
      ...datos,
    });
  const ingresosDelAnio = async (quien: Escenario): Promise<number> =>
    (
      (await quien.get('/arrendadores/panel').expect(200)).body as {
        anio: { total_actual_centavos: number };
      }
    ).anio.total_actual_centavos;
  const suma = (filas: { valor_centavos: number }[]) =>
    filas.reduce((s, f) => s + f.valor_centavos, 0);

  it('lo que quien arrienda propone no es deuda hasta que el inquilino lo acepta desde su cuenta', async () => {
    const v = await e.existenteVinculado();
    const id = await conCosto(v);
    await e
      .subir(`/solicitudes-mantenimiento/${id}/seguimientos`)
      .field('tipo', 'FACTURA')
      .attach('archivo', archivoDePrueba('pdf', 'factura'), {
        filename: 'f.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const loQueVe = async () =>
      (await e.get(`/inquilino/solicitudes/${id}`, v.inquilino).expect(200))
        .body as Detalle;
    expect((await loQueVe()).seguimientos).toEqual([]);

    const antes = await cuenta(v);
    const deMas = await cobrar(id, COSTO + 1).expect(409);
    expect(codigoDe(deMas)).toBe('SUPERA_EL_COSTO');
    const propuesto = ultimo(await cobrar(id, 300_000).expect(201));
    expect(propuesto).toMatchObject({
      estado: 'PROPUESTO',
      sentido: 'LO_PAGA_EL_INQUILINO',
      pendiente_centavos: 0,
    });
    expect(codigoDe(await cobrar(id, 100_000).expect(409))).toBe(
      'YA_HAY_UN_COBRO',
    );

    // Ya puede ver el costo y la factura.
    const visto = await loQueVe();
    expect(visto.seguimientos).toMatchObject([{ tipo: 'FACTURA' }]);
    expect(visto.cobros).toMatchObject([
      { costo_centavos: COSTO, valor_centavos: 300_000 },
    ]);
    // No aparece en ninguna suma ni se puede pagar.
    expect(await cuenta(v)).toEqual(antes);
    const sinAceptar = await anotar(v, {
      concepto: 'ARREGLO',
      cobro_arreglo_id: propuesto.id,
      monto_centavos: 1_000,
    }).expect(409);
    expect(codigoDe(sinAceptar)).toBe('SIN_COBRO_POR_PAGAR');

    // Nadie acepta por el otro.
    const ruta = `${propuesto.id}/respuesta`;
    const solo = await e
      .post(`${cobros(id)}/${ruta}`, { respuesta: 'ACEPTO' })
      .expect(409);
    expect(codigoDe(solo)).toBe('RESPONDE_LA_OTRA_PARTE');
    const ajeno = await e.existenteVinculado();
    await e
      .post(`${suyos(id)}/${ruta}`, { respuesta: 'ACEPTO' }, ajeno.inquilino)
      .expect(404);
    await e
      .post(`${cobros(id)}/${ruta}`, { respuesta: 'ACEPTO' }, v.inquilino)
      .expect(401);
    expect(await cuenta(v)).toEqual(antes);

    await e
      .post(`${suyos(id)}/${ruta}`, { respuesta: 'ACEPTO' }, v.inquilino)
      .expect(200);
    const despues = await cuenta(v);
    // Es un cobro aparte: los meses y el estado de pago no cambian.
    expect(despues.periodos).toEqual(antes.periodos);
    expect(despues.estadoPago).toBe(antes.estadoPago);
    expect(despues.otros_cobros).toMatchObject([
      { total: 300_000, pagado: 0, pendiente: 300_000 },
    ]);
    expect(
      codigoDe(
        await e
          .post(`${suyos(id)}/${ruta}`, { respuesta: 'NO_ACEPTO' }, v.inquilino)
          .expect(409),
      ),
    ).toBe('PROPUESTA_CERRADA');

    // Bajar el costo por debajo de lo aceptado cobraría más de lo que costó.
    const bajo = await e
      .patch(`/solicitudes-mantenimiento/${id}`, { costo_centavos: 200_000 })
      .expect(409);
    expect(codigoDe(bajo)).toBe('COSTO_MENOR_QUE_EL_COBRO');
  });

  it('un cobro aceptado se paga por los dos caminos, nunca de más, y sin él no hay paz y salvo', async () => {
    const v = await e.existenteVinculado();
    const id = await conCosto(v);
    const { periodos } = await cuenta(v);
    for (const p of periodos) {
      await anotar(v, {
        periodo: p.periodo.slice(0, 10),
        monto_centavos: CANON,
      }).expect(201);
    }
    const { id: cobro } = ultimo(await cobrar(id, 300_000).expect(201));
    const procede = async () =>
      (
        await e
          .get(`/contratos/${v.id}/paz-y-salvo/vista-previa`)
          .query({ alcance: 'COMPLETO' })
          .expect(200)
      ).body as { procede: boolean; motivo: string | null };
    const conPropuesta = await procede();
    expect(conPropuesta.procede).toBe(true);
    expect(JSON.stringify(conPropuesta)).toContain('sin responder');
    await e
      .post(
        `${suyos(id)}/${cobro}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    expect(await procede()).toMatchObject({
      procede: false,
      motivo: 'OTROS_COBROS_PENDIENTES',
    });

    const delCobro = { concepto: 'ARREGLO', cobro_arreglo_id: cobro };
    // Sin decir cuál, o con uno en un pago de arriendo, no se adivina.
    for (const datos of [
      { concepto: 'ARREGLO' },
      { cobro_arreglo_id: cobro, periodo: primerDiaDelMes() },
    ]) {
      const mal = await anotar(v, { ...datos, monto_centavos: 1_000 });
      expect([mal.status, codigoDe(mal)]).toEqual([400, 'COBRO_INVALIDO']);
    }
    const deMas = await anotar(v, {
      ...delCobro,
      monto_centavos: 300_001,
    }).expect(409);
    expect(codigoDe(deMas)).toBe('SUPERA_EL_COBRO');

    const reportado = await e
      .reportar(v, { ...delCobro, monto_centavos: '200000' })
      .expect(201);
    expect((await cuenta(v)).otros_cobros[0].pagado).toBe(0);
    // Lo que falta se paga mientras tanto por el otro camino: el reporte ya no cabe.
    const enMedio = await anotar(v, { ...delCobro, monto_centavos: 200_000 });
    expect([enMedio.status, codigoDe(enMedio)]).toEqual([
      409,
      'PAGO_POR_REVISAR',
    ]);
    await e.patch(`/pagos/${idDe(reportado)}/aprobar`).expect(200);
    await anotar(v, { ...delCobro, monto_centavos: 100_000 }).expect(201);
    const final = await cuenta(v);
    expect(final.otros_cobros).toMatchObject([
      { total: 300_000, pagado: 300_000, pendiente: 0 },
    ]);
    expect(final.periodos.every((p) => p.estado === 'PAGADO')).toBe(true);
    expect((await procede()).procede).toBe(true);
  });

  it('no aceptar queda escrito, no cobra nada y deja proponer otro valor', async () => {
    const v = await e.existenteVinculado();
    const id = await conCosto(v);
    const primero = ultimo(await cobrar(id, COSTO).expect(201));
    await e
      .post(
        `${suyos(id)}/${primero.id}/respuesta`,
        { respuesta: 'NO_ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    const segundo = ultimo(await cobrar(id, 200_000).expect(201));
    const retirado = await e
      .post(`${suyos(id)}/${segundo.id}/retirar`, {}, v.inquilino)
      .expect(409);
    expect(codigoDe(retirado)).toBe('NO_ES_TU_PROPUESTA');
    const r = await e.post(`${cobros(id)}/${segundo.id}/retirar`).expect(200);
    expect((r.body as Detalle).cobros.map((c) => c.estado)).toEqual([
      'NO_ACEPTADO',
      'RETIRADO',
    ]);
    expect((await cuenta(v)).otros_cobros).toEqual([]);
  });

  it('aceptar y retirar al mismo tiempo: gana una sola', async () => {
    const v = await e.existenteVinculado();
    const id = await conCosto(v);
    const { id: cobro } = ultimo(await cobrar(id, 100_000).expect(201));
    const respuestas = await Promise.all([
      e.post(`${cobros(id)}/${cobro}/retirar`),
      e.post(
        `${suyos(id)}/${cobro}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      ),
    ]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 409]);
    const hechos = await prisma.hecho.count({
      where: {
        contrato_id: v.id,
        tipo: { in: ['COBRO_ARREGLO_RESPONDIDO', 'COBRO_ARREGLO_RETIRADO'] },
      },
    });
    expect(hechos).toBe(1);
  });

  it('un descuento aceptado se reparte exacto, el mes se paga con lo que queda e Ingresos suma solo lo recibido', async () => {
    const quien = e;
    e = await Escenario.crear(app);
    try {
      const v = await e.existenteVinculado();
      const id = await pedir(v);
      const VALOR = 750_000;
      const antes = await cuenta(v);
      const vista = (
        await e
          .get(`${suyos(id)}/vista-previa?valor_centavos=${VALOR}`, v.inquilino)
          .expect(200)
      ).body as {
        descuentos: { periodo: string; valor_centavos: number }[];
        base_legal: string[];
      };
      expect(vista.descuentos.map((d) => d.valor_centavos)).toEqual([
        300_000, 300_000, 150_000,
      ]);
      expect(vista.descuentos[0].periodo.slice(0, 10)).toBe(primerDiaDelMes());
      expect(ENTRADAS_BASE_LEGAL.map((x) => x.id)).toEqual(
        expect.arrayContaining(vista.base_legal),
      );

      const archivos = bucket.archivos.size;
      const sinFactura = await e
        .subir(suyos(id), v.inquilino)
        .field('valor_centavos', String(VALOR))
        .expect(400);
      expect(codigoDe(sinFactura)).toBe('FALTA_LA_FACTURA');
      const cobro = ultimo(await pedirDescuento(v, id, VALOR).expect(201));
      expect(suma(cobro.descuentos)).toBe(VALOR);
      expect(await cuenta(v)).toEqual(antes);
      expect(codigoDe(await pedirDescuento(v, id, VALOR).expect(409))).toBe(
        'YA_HAY_UN_COBRO',
      );
      // La factura del que no entró no queda suelta.
      expect(bucket.archivos.size).toBe(archivos + 1);

      const aceptado = ultimo(
        await e
          .post(`${cobros(id)}/${cobro.id}/respuesta`, { respuesta: 'ACEPTO' })
          .expect(200),
      );
      expect(suma(aceptado.descuentos)).toBe(VALOR);
      const con = await cuenta(v);
      expect(con.periodos[0]).toMatchObject({
        canonVigenteCentavos: CANON,
        descuentoCentavos: 300_000,
        aPagarCentavos: 700_000,
        montoAprobadoCentavos: 0,
      });
      expect(
        con.periodos.reduce((s, p) => s + p.descuentoCentavos, 0) +
          suma(con.descuentos_por_venir),
      ).toBe(VALOR);
      expect(await ingresosDelAnio(e)).toBe(0);

      const pago = idDe(
        await anotar(v, {
          periodo: primerDiaDelMes(),
          monto_centavos: 700_000,
        }).expect(201),
      );
      const pagada = await cuenta(v);
      expect(pagada.periodos[0]).toMatchObject({
        estado: 'PAGADO',
        montoAprobadoCentavos: 700_000,
      });
      expect(await ingresosDelAnio(e)).toBe(700_000);
      expect(
        await prisma.documentoEmitido.count({
          where: { pago: { contrato_id: v.id } },
        }),
      ).toBe(1);
      const recibo = await prisma.documentoEmitido.findFirstOrThrow({
        where: { pago_id: pago },
        select: { ruta: true },
      });
      const pdf = bucket.archivos.get(recibo.ruta);
      const texto = textoVisibleDelPdf(
        Buffer.isBuffer(pdf) ? pdf : Buffer.from([]),
      );
      expect(texto).toContain('Descuento de ese mes');

      // Lo de un mes pagado no se quita; lo de los demás, solo si aceptan los dos.
      const quitar = `${cobro.id}/quitar-descuento`;
      await e.post(`${cobros(id)}/${quitar}`).expect(200);
      expect(
        codigoDe(
          await e
            .post(`${cobros(id)}/${quitar}/respuesta`, { respuesta: 'ACEPTO' })
            .expect(409),
        ),
      ).toBe('RESPONDE_LA_OTRA_PARTE');
      expect(await cuenta(v)).toEqual(pagada);
      const quitado = ultimo(
        await e
          .post(
            `${suyos(id)}/${quitar}/respuesta`,
            { respuesta: 'ACEPTO' },
            v.inquilino,
          )
          .expect(200),
      );
      expect(quitado.estado).toBe('ACEPTADO');
      expect(quitado.descuentos.map((d) => d.quitado)).toEqual([
        false,
        true,
        true,
      ]);
      const fin = await cuenta(v);
      expect(fin.periodos[0]).toEqual(pagada.periodos[0]);
      expect(fin.descuentos_por_venir).toEqual([]);
      expect(
        codigoDe(await e.post(`${cobros(id)}/${quitar}`).expect(409)),
      ).toBe('NADA_POR_QUITAR');
    } finally {
      e = quien;
    }
  });

  it('un aumento a mitad de los descuentos no cambia los meses que ya tenían el suyo', async () => {
    const v = await e.existenteVinculado();
    const id = await pedir(v);
    const cobro = ultimo(await pedirDescuento(v, id, 1_000_000).expect(201));
    await e
      .post(`${cobros(id)}/${cobro.id}/respuesta`, { respuesta: 'ACEPTO' })
      .expect(200);
    const filas = () =>
      prisma.descuentoCanon.findMany({
        where: { contrato_id: v.id },
        orderBy: { periodo: 'asc' },
      });
    const antes = await filas();
    const primero = (await cuenta(v)).periodos[0];
    await prisma.$transaction([
      prisma.incrementoIPC.create({
        data: {
          contrato_id: v.id,
          porcentaje_ipc_aplicado: 5,
          canon_anterior_centavos: CANON,
          canon_nuevo_centavos: 1_050_000,
          fecha_aplicacion: new Date(primerDiaDelMes(1)),
        },
      }),
      prisma.contrato.update({
        where: { id: v.id },
        data: { canon_centavos: 1_050_000 },
      }),
    ]);
    expect(await filas()).toEqual(antes);
    expect((await cuenta(v)).periodos[0]).toEqual(primero);
  });

  it('al terminar, lo que no se alcanzó a descontar queda como saldo a favor, sin compensarlo', async () => {
    const v = await e.existenteVinculado();
    const id = await pedir(v);
    const cobro = ultimo(await pedirDescuento(v, id, 1_200_000).expect(201));
    await e
      .post(`${cobros(id)}/${cobro.id}/respuesta`, { respuesta: 'ACEPTO' })
      .expect(200);
    await prisma.contrato.update({
      where: { id: v.id },
      data: { estado: 'VENCIDO', fecha_fin: new Date(enDias(-1)) },
    });
    const fin = await cuenta(v);
    expect(fin.saldo_a_favor_centavos).toBeGreaterThan(0);
    expect(
      fin.saldo_a_favor_centavos +
        fin.periodos.reduce((s, p) => s + p.descuentoCentavos, 0),
    ).toBe(1_200_000);
  });
});
