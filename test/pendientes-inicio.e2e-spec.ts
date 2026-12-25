import { Client } from 'pg';
import type { PanelArrendadorDto } from '../src/arrendador/dto/panel-arrendador.dto';
import type { ContratoDeListaInquilinoDto } from '../src/inquilino-panel/dto/contrato-lista-inquilino.dto';
import type {
  MiParteDto,
  RepartoDto,
  VistaPreviaRepartoDto,
} from '../src/servicio/reparto/dto/reparto.dto';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
} from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';

const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const mes = primerDiaDelMes().slice(0, 7);
const VACIO = { cantidad: 0, elementos: [] };
const NADA_ARRENDADOR = {
  desacuerdos_abiertos: VACIO,
  partes_por_confirmar: VACIO,
  reclamos_de_partes: VACIO,
  servicios_por_confirmar: VACIO,
};
const NADA_INQUILINO = {
  pagos_anotados_sin_responder: VACIO,
  desacuerdos_abiertos: VACIO,
  partes_por_dar: VACIO,
  // BK2 G8
  anulaciones_por_responder: VACIO,
  arreglos_por_responder: VACIO,
  cobros_por_responder: VACIO,
  entregas_por_responder: VACIO,
  acuerdos_por_responder: VACIO,
  cuotas_vencidas: VACIO,
};

interface Vecino {
  id: string;
  token: string;
  unidadId: string;
  unidad: string;
}

describe('Pendientes para el inicio de cada rol (BK1-C)', () => {
  let entorno: AppDePrueba;
  let e: Escenario;
  let otro: Escenario;
  let inmuebleId: string;
  let ana: Vecino;
  let beto: Vecino;
  let consecutivo = 0;

  beforeAll(async () => {
    entorno = await levantarApp();
    otro = await Escenario.crear(entorno.app, 'Otra Persona');
  });
  afterAll(() => entorno.cerrar());

  async function vecino(unidad: string): Promise<Vecino> {
    consecutivo += 1;
    const ruta = `/inmuebles/${inmuebleId}/unidades`;
    const unidadId = idDe(
      await e
        .post(ruta, {
          nombre: unidad,
          tipo: 'APARTAMENTO',
          canon_base_centavos: 100_000_000,
          uso_permitido: 'RESIDENCIAL',
          numero_habitaciones: 2,
          numero_banos: 1,
          metros_cuadrados: 50,
          ocupantes_maximos: 9,
          acepta_mascotas: true,
        })
        .expect(201),
    );
    await e
      .post(`${ruta}/${unidadId}/servicios`, {
        servicios: [
          { servicio: 'AGUA', modo: 'SE_REPARTE' },
          { servicio: 'LUZ', modo: 'QUIEN_VIVE_AHI' },
        ],
      })
      .expect(200);
    const contrato = await crearContrato(entorno.app, e.token, unidadId, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: 'Eustaquia Valderrama',
        cedula: String(80_000_000 + consecutivo),
        telefono: '3114567890',
      },
    });
    const token = await autenticarInquilino(
      entorno.app,
      contrato.codigo_acceso?.codigo ?? '',
      `pendientes-${consecutivo}@correo.com`,
    );
    return { id: contrato.id, token, unidadId, unidad };
  }

  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
    inmuebleId = idDe(
      await e
        .post('/inmuebles', {
          direccion: 'Calle 45 # 6-78',
          ciudad: 'Tunja',
          estrato: 3,
          matricula_inmobiliaria: `PE-${consecutivo}`,
        })
        .expect(201),
    );
    ana = await vecino('Apto Girasol');
    beto = await vecino('Apto Magnolia');
  });

  const delPanel = async (quien = e) => {
    const { pendientes } = cuerpo<PanelArrendadorDto>(
      await quien.get('/arrendadores/panel').expect(200),
    );
    return {
      desacuerdos_abiertos: pendientes.desacuerdos_abiertos,
      partes_por_confirmar: pendientes.partes_por_confirmar,
      reclamos_de_partes: pendientes.reclamos_de_partes,
      servicios_por_confirmar: pendientes.servicios_por_confirmar,
    };
  };
  const misContratos = async (v: Vecino) =>
    cuerpo<ContratoDeListaInquilinoDto[]>(
      await e.get('/inquilino/contratos', v.token).expect(200),
    );
  const de = async (v: Vecino) =>
    (await misContratos(v)).find((c) => c.id === v.id)!.pendientes;

  // Dos pagos del mismo valor y día se toman por repetidos.
  const anotar = async (v: Vecino, monto_centavos = 1_000_000) =>
    idDe(
      await e
        .post(`/contratos/${v.id}/pagos`, {
          monto_centavos,
          fecha: enDias(0),
          medio: 'EFECTIVO',
        })
        .expect(201),
    );
  const responder = (v: Vecino, pago: string, respuesta: string) =>
    e
      .post(`/inquilino/pagos/${pago}/respuesta`, { respuesta }, v.token)
      .expect(200);

  const factura = async () =>
    idDe(
      await e
        .post(`/inmuebles/${inmuebleId}/facturas-servicio`, {
          servicio: 'AGUA',
          mes,
          valor_centavos: 10_000_000,
          confirmar_repetida: true,
        })
        .expect(201),
    );
  const repartir = async (id: string, quienes = [ana, beto]) => {
    const ajuste = {
      metodo: 'PARTES_IGUALES',
      participantes: quienes.map((v) => ({ unidad_id: v.unidadId, peso: 1 })),
    };
    const ruta = `/facturas-servicio/${id}/reparto`;
    const { huella } = cuerpo<VistaPreviaRepartoDto>(
      await e.post(`${ruta}/vista-previa`, ajuste).expect(200),
    );
    return cuerpo<RepartoDto>(
      await e.post(ruta, { ...ajuste, huella }).expect(200),
    );
  };
  const parteDe = async (v: Vecino) =>
    cuerpo<MiParteDto[]>(
      await e.get(`/inquilino/contratos/${v.id}/partes`, v.token).expect(200),
    )[0];
  const conMiParte = (v: Vecino, id: string, que: string, datos = {}) =>
    e
      .post(`/inquilino/contratos/${v.id}/partes/${id}/${que}`, datos, v.token)
      .expect(200);

  it('sin nada por hacer, todo va en cero y con su forma', async () => {
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
    expect(await de(ana)).toEqual(NADA_INQUILINO);
  });

  it('un pago anotado: lo ve quien debe responder; en desacuerdo lo ven los dos; al cerrarlo desaparece', async () => {
    const pago = await anotar(ana);
    expect(await de(ana)).toEqual({
      ...NADA_INQUILINO,
      pagos_anotados_sin_responder: {
        cantidad: 1,
        elementos: [
          {
            pago_id: pago,
            concepto: 'CANON',
            mes: expect.stringMatching(/^\d{4}-\d{2}$/) as string,
            monto_centavos: 1_000_000,
            medio: 'EFECTIVO',
            fecha_reportada: `${enDias(0)}T00:00:00.000Z`,
          },
        ],
      },
    });
    // A quien arrienda no le toca hacer nada todavía, y a nadie más le aparece.
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
    expect(await de(beto)).toEqual(NADA_INQUILINO);

    await responder(ana, pago, 'NO_FUE_ASI');
    const desacuerdo = {
      desacuerdo_id: expect.any(String) as string,
      pago_id: pago,
      tipo: 'NO_LO_ENTREGUE',
      abierto_en: expect.any(String) as string,
    };
    expect(await de(ana)).toEqual({
      ...NADA_INQUILINO,
      desacuerdos_abiertos: { cantidad: 1, elementos: [desacuerdo] },
    });
    expect(await delPanel()).toEqual({
      ...NADA_ARRENDADOR,
      desacuerdos_abiertos: {
        cantidad: 1,
        elementos: [
          {
            ...desacuerdo,
            contrato_id: ana.id,
            unidad: ana.unidad,
            inmueble: 'Calle 45 # 6-78',
          },
        ],
      },
    });
    expect(await de(beto)).toEqual(NADA_INQUILINO);
    expect(await delPanel(otro)).toEqual(NADA_ARRENDADOR);

    await e
      .post(`/pagos/${pago}/anular`, { motivo: 'PAGO_REPETIDO' })
      .expect(200);
    expect(await de(ana)).toEqual(NADA_INQUILINO);
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
  });

  it('un pago que se confirma, o que se anula sin responder, deja de estar pendiente', async () => {
    await responder(ana, await anotar(ana), 'CONFIRMO');
    const repetido = await anotar(ana, 1_000_001);
    expect((await de(ana)).pagos_anotados_sin_responder.cantidad).toBe(1);
    await e
      .post(`/pagos/${repetido}/anular`, { motivo: 'PAGO_REPETIDO' })
      .expect(200);
    expect(await de(ana)).toEqual(NADA_INQUILINO);
  });

  it('una parte: por dar, por confirmar y recibida', async () => {
    const id = await factura();
    await repartir(id);
    const parte = await parteDe(ana);
    expect((await de(ana)).partes_por_dar).toEqual({
      cantidad: 1,
      elementos: [
        {
          parte_id: parte.id,
          factura_id: id,
          servicio: 'AGUA',
          mes,
          falta_centavos: 5_000_000,
          vence: null,
        },
      ],
    });
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);

    await conMiParte(ana, parte.id, 'dada', { medio: 'TRANSFERENCIA' });
    expect(await de(ana)).toEqual(NADA_INQUILINO);
    expect((await de(beto)).partes_por_dar.cantidad).toBe(1);
    expect(await delPanel()).toEqual({
      ...NADA_ARRENDADOR,
      partes_por_confirmar: {
        cantidad: 1,
        elementos: [
          {
            parte_id: parte.id,
            factura_id: id,
            contrato_id: ana.id,
            unidad: ana.unidad,
            inmueble: 'Calle 45 # 6-78',
            servicio: 'AGUA',
            mes,
            dicho_centavos: 5_000_000,
            dicha_en: expect.any(String) as string,
          },
        ],
      },
    });
    expect(await delPanel(otro)).toEqual(NADA_ARRENDADOR);

    await e.post(`/partes-factura/${parte.id}/recibida`).expect(200);
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
  });

  it('un reclamo lo ve quien arrienda hasta que lo responde', async () => {
    const id = await factura();
    await repartir(id);
    const parte = await parteDe(ana);
    await conMiParte(ana, parte.id, 'reclamo', {
      motivo: 'PERSONAS_EQUIVOCADAS',
    });
    // Mientras se responde, a quien reclamó no le toca darla.
    expect(await de(ana)).toEqual(NADA_INQUILINO);
    const { reclamos_de_partes, ...resto } = await delPanel();
    expect(resto).toEqual({
      desacuerdos_abiertos: VACIO,
      partes_por_confirmar: VACIO,
      servicios_por_confirmar: VACIO,
    });
    expect(reclamos_de_partes).toEqual({
      cantidad: 1,
      elementos: [
        {
          reclamo_id: expect.any(String) as string,
          parte_id: parte.id,
          factura_id: id,
          contrato_id: ana.id,
          unidad: ana.unidad,
          inmueble: 'Calle 45 # 6-78',
          servicio: 'AGUA',
          mes,
          motivo: 'PERSONAS_EQUIVOCADAS',
          creado_en: expect.any(String) as string,
        },
      ],
    });
    expect(await delPanel(otro)).toEqual(NADA_ARRENDADOR);
    await e
      .post(
        `/reclamos-parte/${reclamos_de_partes.elementos[0].reclamo_id}/rechazar`,
        { explicacion: 'Así quedó acordado.' },
      )
      .expect(200);
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
    expect((await de(ana)).partes_por_dar.cantidad).toBe(1);
  });

  it('solo vale el último reparto, y una factura anulada no deja nada', async () => {
    const id = await factura();
    await repartir(id);
    await conMiParte(ana, (await parteDe(ana)).id, 'dada');
    // En el reparto nuevo solo queda beto: lo viejo no vuelve a aparecer.
    await repartir(id, [beto]);
    expect((await de(ana)).partes_por_dar).toEqual(VACIO);
    expect((await de(beto)).partes_por_dar).toMatchObject({
      cantidad: 1,
      elementos: [{ falta_centavos: 10_000_000 }],
    });
    // Lo que ana dijo que dio sigue por confirmar, una sola vez y con la parte de ahora.
    expect((await delPanel()).partes_por_confirmar).toMatchObject({
      cantidad: 1,
      elementos: [{ contrato_id: ana.id, dicho_centavos: 5_000_000 }],
    });

    await conMiParte(beto, (await parteDe(beto)).id, 'dada');
    await e
      .post(`/facturas-servicio/${id}/anular`, { motivo: 'REPETIDA' })
      .expect(200);
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
    expect(await de(beto)).toEqual(NADA_INQUILINO);
  });

  it('un servicio que dice que pagó, hasta que se confirma; con comprobante no hace falta', async () => {
    const subir = (v: Vecino, valor: string) =>
      e
        .subir(`/inquilino/contratos/${v.id}/facturas-servicio`, v.token)
        .field('servicio', 'LUZ')
        .field('mes', mes)
        .field('valor_centavos', valor);
    const id = idDe(await subir(ana, '8000000').expect(201));
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
    await e
      .post(
        `/inquilino/contratos/${ana.id}/facturas-servicio/${id}/pago`,
        { pagada_en: enDias(0) },
        ana.token,
      )
      .expect(200);
    await subir(beto, '7000000')
      .field('pagada_en', enDias(0))
      .attach('comprobante', archivoDePrueba('png', 'luz'), {
        filename: 'c.png',
        contentType: 'image/png',
      })
      .expect(201);
    expect(await delPanel()).toEqual({
      ...NADA_ARRENDADOR,
      servicios_por_confirmar: {
        cantidad: 1,
        elementos: [
          {
            factura_id: id,
            contrato_id: ana.id,
            unidad: ana.unidad,
            inmueble: 'Calle 45 # 6-78',
            servicio: 'LUZ',
            mes,
            valor_centavos: 8_000_000,
            pagada_en: `${enDias(0)}T00:00:00.000Z`,
          },
        ],
      },
    });
    expect(await delPanel(otro)).toEqual(NADA_ARRENDADOR);
    await e.post(`/facturas-servicio/${id}/pago`).expect(200);
    expect(await delPanel()).toEqual(NADA_ARRENDADOR);
  });

  it('van hasta cinco, primero los más viejos, y la cantidad es la de verdad', async () => {
    const pagos: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      pagos.push(await anotar(ana, 10_000 + i));
    }
    const { cantidad, elementos } = (await de(ana))
      .pagos_anotados_sin_responder;
    expect(cantidad).toBe(6);
    expect(elementos.map((p) => p.pago_id)).toEqual(pagos.slice(0, 5));

    for (const pago of pagos) await responder(ana, pago, 'NO_FUE_ASI');
    for (const { cantidad: c, elementos: d } of [
      (await de(ana)).desacuerdos_abiertos,
      (await delPanel()).desacuerdos_abiertos,
    ]) {
      expect(c).toBe(6);
      expect(d.map((x: { pago_id: string | null }) => x.pago_id)).toEqual(
        pagos.slice(0, 5),
      );
    }
  });

  it('el número de consultas no crece con los contratos ni con los pendientes', async () => {
    const espia = jest.spyOn(Client.prototype, 'query');
    const contar = async (que: () => Promise<unknown>) => {
      espia.mockClear();
      await que();
      return espia.mock.calls.length;
    };
    try {
      const conUno = async (monto: number) => {
        const id = await factura();
        await repartir(id);
        await conMiParte(beto, (await parteDe(beto)).id, 'dada');
        await responder(ana, await anotar(ana, monto), 'NO_FUE_ASI');
        await anotar(ana, monto + 1);
      };
      await conUno(10_000);
      const antes = [
        await contar(() => delPanel()),
        await contar(() => misContratos(ana)),
      ];
      expect(Math.min(...antes)).toBeGreaterThan(1);

      // La misma persona con otros dos arriendos, y más de todo.
      for (const nombre of ['Apto Azucena', 'Apto Clavel']) {
        const mas = await vecino(nombre);
        const { inquilino_id } =
          await entorno.prisma.contrato.findUniqueOrThrow({
            where: { id: ana.id },
          });
        await entorno.prisma.contrato.update({
          where: { id: mas.id },
          data: { inquilino_id },
        });
        await anotar(mas);
      }
      await conUno(20_000);
      expect(await misContratos(ana)).toHaveLength(3);
      expect([
        await contar(() => delPanel()),
        await contar(() => misContratos(ana)),
      ]).toEqual(antes);
    } finally {
      espia.mockRestore();
    }
  });
});
