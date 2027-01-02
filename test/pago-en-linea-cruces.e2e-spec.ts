import type { Prisma } from '@prisma/client';
import { HerramientasAsistenteService } from '../src/asistente/herramientas/herramientas-asistente.service';
import type { ContratoPorDecidirDto } from '../src/contrato/por-decidir/por-decidir.dto';
import { PorDecidirService } from '../src/contrato/por-decidir/por-decidir.service';
import { InquilinoPanelService } from '../src/inquilino-panel/inquilino-panel.service';
import { PagosEnLineaService } from '../src/pagos-en-linea/pagos-en-linea.service';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import {
  avisar,
  avisoDe,
  codigoDe,
  configurar,
  encender,
  Pagina,
  type PagoEnLinea,
  QuienPaga,
  WompiFalso,
} from './pago-en-linea.datos';

const CANON = 1_000_000;
const MES = primerDiaDelMes(-3);

/** Dónde el pago en línea se cruza con lo demás (BK4 J6, revisión cruzada). */
describe('Cruces del pago en línea de mentira (BK4 J6)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    configurar('de_mentira');
    prueba = await levantarApp();
  });
  beforeEach(async () => {
    e = await Escenario.crear(prueba.app);
    await encender(e);
  });
  afterAll(async () => {
    configurar();
    await prueba.cerrar();
  });
  const paga = (v: Vinculado) => new QuienPaga(e, v);
  const pagina = (p: PagoEnLinea) =>
    new Pagina(prueba.app, p.direccion_para_pagar!);
  const proponer = (v: Vinculado) =>
    e.post(
      `/inquilino/contratos/${v.id}/acuerdos`,
      {
        cubre: [{ concepto: 'CANON', periodo: MES }],
        iguales: { cantidad: 2, primera: enDias(5) },
      },
      v.inquilino,
    );
  const EN_CURSO = [409, 'PAGO_EN_LINEA_EN_CURSO'];

  it('mientras se paga un mes, o una cuota, no se acepta ni se termina un acuerdo que lo toca', async () => {
    const v = await e.existenteVinculado({ cuentas_desde: MES });
    const aceptar = (id: string) =>
      e.post(`/contratos/${v.id}/acuerdos/${id}/aceptar`, { entiendo: true });
    const otro = await paga(v).empezar({ periodo: primerDiaDelMes(-2) });
    // Uno de otro mes no estorba.
    const acuerdo = idDe(await proponer(v).expect(201));
    const p = await paga(v).empezar({ periodo: MES });
    const r = await aceptar(acuerdo);
    expect([r.status, codigoDe(r)]).toEqual(EN_CURSO);
    await paga(v).cancelar(p.id).expect(200);
    const { cuotas } = (await aceptar(acuerdo).expect(200)).body as {
      cuotas: { id: string }[];
    };
    await paga(v).cancelar(otro.id).expect(200);

    const cuota = await paga(v).empezar({
      concepto: 'CUOTA_ACUERDO',
      cuota_id: cuotas[0].id,
    });
    // Pedirlo no cambia nada; aceptarlo sí, y ahí se comprueba.
    await e.post(`/contratos/${v.id}/acuerdos/${acuerdo}/terminar`).expect(200);
    const terminado = await e.post(
      `/inquilino/contratos/${v.id}/acuerdos/${acuerdo}/terminar/respuesta`,
      { respuesta: 'ACEPTO' },
      v.inquilino,
    );
    expect([terminado.status, codigoDe(terminado)]).toEqual(EN_CURSO);
    await pagina(cuota).enviar().expect(303);
    expect((await paga(v).ver(cuota.id)).pago_id).not.toBeNull();
  });

  it('aceptar el acuerdo y empezar a pagar a la vez: nunca quedan los dos', async () => {
    for (let i = 0; i < 4; i += 1) {
      const v = await e.existenteVinculado({ cuentas_desde: MES });
      const acuerdo = idDe(await proponer(v).expect(201));
      const r = await Promise.all([
        e.post(`/contratos/${v.id}/acuerdos/${acuerdo}/aceptar`, {
          entiendo: true,
        }),
        paga(v).pedir({ periodo: MES }),
      ]);
      expect(r.map((x) => x.status >= 400).sort()).toEqual([false, true]);
    }
  });

  it('mientras se paga un cobro, no se perdona', async () => {
    const v = await e.existenteVinculado({});
    const arreglo = idDe(
      await e
        .post(`/contratos/${v.id}/arreglos`, {
          descripcion: 'Se dañó la chapa',
          costo_centavos: 300_000,
          resuelta_el: enDias(0),
        })
        .expect(201),
    );
    const { cobros } = (
      await e
        .post(`/solicitudes-mantenimiento/${arreglo}/cobros`, {
          valor_centavos: 300_000,
          motivo: 'Un golpe',
        })
        .expect(201)
    ).body as { cobros: { id: string }[] };
    const cobro = cobros[0].id;
    await e
      .post(
        `/inquilino/solicitudes/${arreglo}/cobros/${cobro}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    const p = await paga(v).empezar({
      concepto: 'ARREGLO',
      cobro_arreglo_id: cobro,
    });
    const perdonar = () =>
      e.post(`/solicitudes-mantenimiento/${arreglo}/cobros/${cobro}/perdonar`, {
        entiendo: true,
      });
    const r = await perdonar();
    expect([r.status, codigoDe(r)]).toEqual(EN_CURSO);
    await pagina(p).enviar('RECHAZADO').expect(303);
    await perdonar().expect(200);
  });

  it('por decidir y el panel de quien vive ahí apartan los meses de prueba; los demás siguen igual', async () => {
    const conMes = async (enLinea: boolean) => {
      const v = await e.existenteVinculado({
        fecha_inicio: enDias(-330),
        fecha_fin: enDias(60),
        cuentas_desde: primerDiaDelMes(),
        dia_pago: 28,
      });
      if (enLinea) {
        await pagina(await paga(v).empezar())
          .enviar()
          .expect(303);
      } else {
        await e
          .post(`/contratos/${v.id}/pagos`, {
            monto_centavos: CANON,
            fecha: enDias(0),
            medio: 'TRANSFERENCIA',
          })
          .expect(201);
      }
      return v;
    };
    const dePrueba = await conMes(true);
    const real = await conMes(false);
    jest.useFakeTimers({
      now: Date.now() + 40 * 86_400_000,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    try {
      const lista = await prueba.app
        .get(PorDecidirService)
        .listar(e.arrendadorId);
      const de = ({ id }: Vinculado): ContratoPorDecidirDto =>
        lista.find((c) => c.contrato_id === id)!;
      expect(de(dePrueba).pagos).toMatchObject({
        a_tiempo: 0,
        tarde: 0,
        de_prueba: 1,
      });
      expect(de(dePrueba).ultimos_12_meses[0]).toMatchObject({
        como: 'A_TIEMPO',
        de_prueba: true,
      });
      expect(de(real).pagos).toMatchObject({ a_tiempo: 1, de_prueba: 0 });
      expect(de(real).ultimos_12_meses[0]).toMatchObject({
        como: 'A_TIEMPO',
        de_prueba: false,
      });
      expect(de(dePrueba).pagos.debe).toBe(de(real).pagos.debe);

      const puntualidad = async ({ id }: Vinculado) => {
        const { inquilino_id } = await prueba.prisma.contrato.findUniqueOrThrow(
          { where: { id } },
        );
        const panel = await prueba.app
          .get(InquilinoPanelService)
          .obtenerPanel(inquilino_id, id);
        return 'puntualidad' in panel ? panel.puntualidad : null;
      };
      const { total } = (await puntualidad(real))!;
      expect(await puntualidad(real)).toEqual({
        a_tiempo: 1,
        total,
        de_prueba: 0,
      });
      expect(await puntualidad(dePrueba)).toEqual({
        a_tiempo: 0,
        total: total - 1,
        de_prueba: 1,
      });
    } finally {
      jest.useRealTimers();
    }

    // Y el asistente lo dice al hablar de la cuenta de un contrato, a los dos.
    const cuenta = async ({ id }: Vinculado, suya: boolean) => {
      const { inquilino_id } = await prueba.prisma.contrato.findUniqueOrThrow({
        where: { id },
      });
      return JSON.stringify(
        await prueba.app
          .get(HerramientasAsistenteService, { strict: false })
          .ejecutar(
            suya ? 'mi_estado_de_cuenta' : 'estado_cuenta_contrato',
            { contrato_id: id },
            suya
              ? { rol: 'INQUILINO', inquilinoId: inquilino_id }
              : { rol: 'ARRENDADOR', arrendadorId: e.arrendadorId },
          ),
      );
    };
    for (const suya of [true, false]) {
      expect(await cuenta(dePrueba, suya)).toContain(
        '"pagado_de_prueba_cop":"$10.000"',
      );
      expect(await cuenta(real, suya)).not.toMatch(/prueba/);
    }
  });

  it('aprobar contra todo lo demás a la vez: ningún error del servidor y a lo sumo un pago por cosa', async () => {
    for (let i = 0; i < 4; i += 1) {
      const o = await Escenario.crear(prueba.app);
      await encender(o);
      const v = await o.existenteVinculado({
        cuentas_desde: primerDiaDelMes(-1),
      });
      const q = new QuienPaga(o, v);
      const anterior = await q.empezar({ periodo: primerDiaDelMes(-1) });
      await pagina(anterior).enviar().expect(303);
      const { pago_id } = await q.ver(anterior.id);
      const actual = { periodo: primerDiaDelMes() };
      const p = await q.empezar(actual);
      const todos = await Promise.all([
        pagina(p).enviar(),
        pagina(p).enviar('RECHAZADO'),
        q.cancelar(p.id),
        o.post(`/pagos/${pago_id}/anular`, { motivo: 'VALOR_EQUIVOCADO' }),
        o.post(`/contratos/${v.id}/paz-y-salvo`),
        o.patch('/arrendadores/perfil', { acepta_pago_en_linea: false }),
        q.pedir(actual),
        o.post(
          '/cuenta/baja',
          { contrasena: 'clave1234', entiendo: true },
          v.inquilino,
        ),
      ]);
      expect(todos.filter((r) => r.status >= 500).map((r) => r.text)).toEqual(
        [],
      );
      expect(
        await prueba.prisma.pago.count({
          where: {
            contrato_id: v.id,
            periodo: new Date(actual.periodo),
            estado: 'APROBADO',
          },
        }),
      ).toBeLessThanOrEqual(1);
    }
  }, 60_000);
});

describe('Cruces del pago en línea con Wompi (BK4 J6)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let wompi: WompiFalso;

  beforeAll(async () => {
    wompi = new WompiFalso();
    configurar('wompi_pruebas');
    prueba = await levantarApp();
    e = await Escenario.crear(prueba.app);
    await encender(e);
  });
  afterAll(async () => {
    configurar();
    await prueba.cerrar();
    wompi.quitar();
  });
  const revisar = () => prueba.app.get(PagosEnLineaService).revisar();
  const empezado = async () => {
    const v = await e.existenteVinculado({ cuentas_desde: MES });
    const q = new QuienPaga(e, v);
    return { v, q, p: await q.empezar({ periodo: MES }) };
  };
  const pagosDe = (where: Prisma.PagoWhereInput) =>
    prueba.prisma.pago.findMany({ where });
  const aprobado = async () => {
    const { v, q, p } = await empezado();
    const t = wompi.pagar(p.direccion_para_pagar!);
    await avisar(prueba.app, avisoDe(t)).expect(200);
    expect((await q.ver(p.id)).estado).toBe('APROBADO');
    return { v, q, p, t };
  };

  it('un reverso que llega cuando la pasarela no contesta no se pierde: se repite el aviso', async () => {
    const { v, t } = await aprobado();
    const aviso = avisoDe(wompi.cambiar(t, 'VOIDED'), { timestamp: 7 });
    wompi.caido = true;
    await avisar(prueba.app, aviso).expect(503, { recibido: false });
    wompi.caido = false;
    await avisar(prueba.app, aviso).expect(200);
    expect((await pagosDe({ contrato_id: v.id }))[0].estado).toBe('ANULADO');
  });

  it('y si nunca llega el aviso, la tarea del día lo encuentra en los siguientes tres días', async () => {
    const { v, p, t } = await aprobado();
    const viejo = await aprobado();
    await prueba.prisma.intentoPagoEnLinea.update({
      where: { id: viejo.p.id },
      data: { resuelto_en: new Date(Date.now() - 4 * 86_400_000) },
    });
    wompi.cambiar(t, 'VOIDED');
    wompi.cambiar(viejo.t, 'VOIDED');
    await revisar();
    expect((await pagosDe({ contrato_id: v.id }))[0].estado).toBe('ANULADO');
    expect((await pagosDe({ contrato_id: viejo.v.id }))[0].estado).toBe(
      'APROBADO',
    );
    // Ya devuelto: no se vuelve a preguntar por él.
    wompi.pedidos.length = 0;
    await revisar();
    expect(wompi.pedidos.filter((x) => x.url.includes(t.id))).toEqual([]);
    expect(p.id).toBeTruthy();
  });

  it('no pasó, se intentó otra vez en la misma página y pasó: se aplica si todavía se debe', async () => {
    const { v, q, p } = await empezado();
    const rechazar = () =>
      avisar(
        prueba.app,
        avisoDe(wompi.pagar(p.direccion_para_pagar!, 'DECLINED')),
      ).expect(200);
    await rechazar();
    expect((await q.ver(p.id)).estado).toBe('RECHAZADO');
    await avisar(
      prueba.app,
      avisoDe(wompi.pagar(p.direccion_para_pagar!)),
    ).expect(200);
    expect(await q.ver(p.id)).toMatchObject({
      estado: 'APROBADO',
      por_aclarar: null,
    });
    expect(await pagosDe({ contrato_id: v.id })).toHaveLength(1);
    // Que después digan otra vez que una no pasó no cambia nada.
    await rechazar();
    expect((await q.ver(p.id)).estado).toBe('APROBADO');
  });

  it('lo mismo sin que llegue el segundo aviso: lo encuentra la consulta', async () => {
    const { v, q, p } = await empezado();
    await avisar(
      prueba.app,
      avisoDe(wompi.pagar(p.direccion_para_pagar!, 'DECLINED')),
    ).expect(200);
    wompi.pagar(p.direccion_para_pagar!);
    expect((await q.ver(p.id)).estado).toBe('APROBADO');
    expect(await pagosDe({ contrato_id: v.id })).toHaveLength(1);
  });

  it('pero si ya hay otro intento en curso de lo mismo, queda por aclarar', async () => {
    const { v, q, p } = await empezado();
    await avisar(
      prueba.app,
      avisoDe(wompi.pagar(p.direccion_para_pagar!, 'DECLINED')),
    ).expect(200);
    const otro = await q.empezar({ periodo: MES });
    await avisar(
      prueba.app,
      avisoDe(wompi.pagar(p.direccion_para_pagar!)),
    ).expect(200);
    expect(await q.ver(p.id)).toMatchObject({
      pago_id: null,
      por_aclarar: { motivo: 'OTRO' },
    });
    await avisar(
      prueba.app,
      avisoDe(wompi.pagar(otro.direccion_para_pagar!)),
    ).expect(200);
    expect((await q.ver(otro.id)).pago_id).not.toBeNull();
    expect(await pagosDe({ contrato_id: v.id })).toHaveLength(1);
  });

  it('un mes que pasó a un acuerdo no «ya estaba pagado»: cambió lo que falta', async () => {
    const { v, q, p } = await empezado();
    await prueba.prisma.intentoPagoEnLinea.update({
      where: { id: p.id },
      data: { vence_en: new Date(Date.now() - 1000) },
    });
    const acuerdo = idDe(
      await e
        .post(
          `/inquilino/contratos/${v.id}/acuerdos`,
          {
            cubre: [{ concepto: 'CANON', periodo: MES }],
            iguales: { cantidad: 2, primera: enDias(5) },
          },
          v.inquilino,
        )
        .expect(201),
    );
    await e
      .post(`/contratos/${v.id}/acuerdos/${acuerdo}/aceptar`, {
        entiendo: true,
      })
      .expect(200);
    await avisar(
      prueba.app,
      avisoDe(wompi.pagar(p.direccion_para_pagar!)),
    ).expect(200);
    expect((await q.ver(p.id)).por_aclarar?.motivo).toBe('CAMBIO_LO_QUE_FALTA');
    expect(await pagosDe({ contrato_id: v.id })).toEqual([]);
  });
});
