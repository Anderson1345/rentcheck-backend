import { createHash } from 'node:crypto';
import { Client } from 'pg';
import type { PanelArrendadorDto } from '../src/arrendador/dto/panel-arrendador.dto';
import type { CierreMesDto } from '../src/historia/dto/historia.dto';
import type { PendientesDelInquilinoDto } from '../src/inquilino-panel/dto/contrato-lista-inquilino.dto';
import type { AlDiaDto } from '../src/servicio/dto/servicio.dto';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';

const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const CANON = 1_000_000;
const ANTERIOR = primerDiaDelMes(-1);

describe('Cierre de la etapa 4 (BK2 G8)', () => {
  let entorno: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    entorno = await levantarApp();
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
  });

  const arreglo = async (v: Vinculado) =>
    idDe(
      await e
        .subir('/solicitudes-mantenimiento', v.inquilino)
        .field('unidadId', v.contrato.unidad.id)
        .field('descripcion', 'Se dañó la chapa de la puerta')
        .field('urgencia', 'MEDIO')
        .expect(201),
    );
  const cambiar = (id: string, datos: object) =>
    e.patch(`/solicitudes-mantenimiento/${id}`, datos).expect(200);
  const resolver = (id: string) =>
    e
      .patch(`/solicitudes-mantenimiento/${id}/estado`, { estado: 'RESUELTO' })
      .expect(200);
  const conCobro = async (v: Vinculado, valor_centavos = 300_000) => {
    const id = await arreglo(v);
    await cambiar(id, { costo_centavos: 600_000 });
    await e
      .post(`/solicitudes-mantenimiento/${id}/cobros`, {
        valor_centavos,
        motivo: 'Fue un golpe',
      })
      .expect(201);
    return id;
  };
  const conDescuento = async (v: Vinculado) => {
    const id = await arreglo(v);
    await e
      .subir(`/inquilino/solicitudes/${id}/cobros`, v.inquilino)
      // Más del 30 % de un mes: siempre queda algo para el siguiente.
      .field('valor_centavos', '500000')
      .attach('factura', archivoDePrueba('pdf', 'factura'), {
        filename: 'f.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    return id;
  };
  const conDeuda = () =>
    e.existenteVinculado({ cuentas_desde: primerDiaDelMes(-3) });
  /** Lo propone quien vive ahí, por los meses vencidos. */
  const proponerAcuerdo = async (v: Vinculado) => {
    const ruta = `/inquilino/contratos/${v.id}/acuerdos`;
    const { se_puede_cubrir } = cuerpo<{
      se_puede_cubrir: { concepto: string; periodo: string }[];
    }>(await e.get(ruta, v.inquilino).expect(200));
    return cuerpo<{ id: string; cuotas: { id: string }[] }>(
      await e
        .post(
          ruta,
          {
            cubre: se_puede_cubrir.map(({ concepto, periodo }) => ({
              concepto,
              periodo,
            })),
            iguales: { cantidad: 2, primera: enDias(5) },
          },
          v.inquilino,
        )
        .expect(201),
    );
  };
  const enviarEntrega = async (v: Vinculado) => {
    await e
      .subir(`/contratos/${v.id}/fotos-inventario`)
      .field('momento', 'ENTREGA')
      .field('zona', 'Sala')
      .attach('foto', archivoDePrueba('jpeg', 'sala'), {
        filename: 'f.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);
    return idDe(
      await e.post(`/contratos/${v.id}/entrega/ENTREGA/enviar`).expect(200),
    );
  };

  const delPanel = async () =>
    cuerpo<PanelArrendadorDto>(await e.get('/arrendadores/panel').expect(200))
      .pendientes;
  const misContratos = async (v: Vinculado) =>
    cuerpo<{ id: string; pendientes: PendientesDelInquilinoDto }[]>(
      await e.get('/inquilino/contratos', v.inquilino).expect(200),
    );
  const suyos = async (v: Vinculado) =>
    (await misContratos(v)).find((c) => c.id === v.id)!.pendientes;

  describe('pendientes', () => {
    it('quién paga un arreglo: solo a quien debe responder, y se va al responder', async () => {
      const v = await e.existenteVinculado();
      const id = await conCobro(v);
      expect((await suyos(v)).cobros_por_responder).toMatchObject({
        cantidad: 1,
        elementos: [
          {
            solicitud_id: id,
            que: 'PROPUESTA',
            sentido: 'LO_PAGA_EL_INQUILINO',
            valor_centavos: 300_000,
          },
        ],
      });
      expect((await delPanel()).cobros_por_responder.cantidad).toBe(0);

      const otro = await conDescuento(v);
      const { cobros_por_responder } = await delPanel();
      expect(cobros_por_responder).toMatchObject({
        cantidad: 1,
        elementos: [
          {
            solicitud_id: otro,
            contrato_id: v.id,
            que: 'PROPUESTA',
            sentido: 'SE_LE_DESCUENTA',
          },
        ],
      });
      expect((await suyos(v)).cobros_por_responder.cantidad).toBe(1);

      const { cobro_id } = cobros_por_responder.elementos[0];
      const deMio = `/solicitudes-mantenimiento/${otro}/cobros/${cobro_id}`;
      await e.post(`${deMio}/respuesta`, { respuesta: 'ACEPTO' }).expect(200);
      expect((await delPanel()).cobros_por_responder.cantidad).toBe(0);
      // Pedir que se quite el descuento lo vuelve a poner donde toca.
      await e.post(`${deMio}/quitar-descuento`).expect(200);
      expect(
        (await suyos(v)).cobros_por_responder.elementos.map((c) => c.que),
      ).toEqual(['PROPUESTA', 'QUITAR_DESCUENTO']);
    });

    it('un arreglo resuelto, una entrega y la anulación de un paz y salvo esperan a quien vive ahí', async () => {
      const v = await e.existenteVinculado({
        cuentas_desde: primerDiaDelMes(1),
      });
      const id = await arreglo(v);
      expect((await suyos(v)).arreglos_por_responder.cantidad).toBe(0);
      await resolver(id);
      const acta = await enviarEntrega(v);
      const documento = idDe(
        await e.post(`/contratos/${v.id}/paz-y-salvo`).expect(201),
      );
      await e
        .post(`/contratos/${v.id}/paz-y-salvo/${documento}/pedir-anulacion`, {
          motivo: 'DATO_EQUIVOCADO',
        })
        .expect(200);

      expect(await suyos(v)).toMatchObject({
        arreglos_por_responder: {
          cantidad: 1,
          elementos: [{ solicitud_id: id }],
        },
        entregas_por_responder: {
          cantidad: 1,
          elementos: [{ acta_id: acta, momento: 'ENTREGA', version: 1 }],
        },
        anulaciones_por_responder: {
          cantidad: 1,
          elementos: [{ documento_id: documento }],
        },
      });
      await e
        .subir(`/inquilino/solicitudes/${id}/respuesta`, v.inquilino)
        .field('respuesta', 'QUEDO_BIEN')
        .expect(200);
      await e
        .post(
          `/inquilino/contratos/${v.id}/entrega/actas/${acta}/aceptar`,
          {},
          v.inquilino,
        )
        .expect(200);
      await e
        .post(
          `/inquilino/contratos/${v.id}/paz-y-salvo/${documento}/responder-anulacion`,
          { respuesta: 'NO_ACEPTO' },
          v.inquilino,
        )
        .expect(200);
      expect(await suyos(v)).toMatchObject({
        arreglos_por_responder: { cantidad: 0 },
        entregas_por_responder: { cantidad: 0 },
        anulaciones_por_responder: { cantidad: 0 },
      });
    });

    it('un acuerdo propuesto espera a la otra parte; una cuota vencida la ven los dos', async () => {
      const v = await conDeuda();
      const { id, cuotas } = await proponerAcuerdo(v);
      expect((await suyos(v)).acuerdos_por_responder.cantidad).toBe(0);
      expect((await delPanel()).acuerdos_por_responder).toMatchObject({
        cantidad: 1,
        elementos: [{ acuerdo_id: id, contrato_id: v.id, que: 'PROPUESTA' }],
      });
      await e
        .post(`/contratos/${v.id}/acuerdos/${id}/aceptar`, { entiendo: true })
        .expect(200);
      expect((await delPanel()).acuerdos_por_responder.cantidad).toBe(0);
      expect((await delPanel()).cuotas_vencidas.cantidad).toBe(0);
      await e.post(`/contratos/${v.id}/acuerdos/${id}/terminar`).expect(200);
      expect((await suyos(v)).acuerdos_por_responder.elementos).toMatchObject([
        { acuerdo_id: id, que: 'TERMINAR' },
      ]);
      expect((await delPanel()).acuerdos_por_responder.cantidad).toBe(0);

      await entorno.prisma.cuotaAcuerdo.update({
        where: { id: cuotas[0].id },
        data: { vence: new Date(enDias(-1)) },
      });
      const vencida = {
        cantidad: 1,
        elementos: [{ acuerdo_id: id, cuota_id: cuotas[0].id, numero: 1 }],
      };
      expect((await delPanel()).cuotas_vencidas).toMatchObject(vencida);
      expect((await suyos(v)).cuotas_vencidas).toMatchObject(vencida);
    });

    it('el número de consultas no crece con los contratos ni con lo que espera respuesta', async () => {
      const espia = jest.spyOn(Client.prototype, 'query');
      const contar = async (que: () => Promise<unknown>) => {
        espia.mockClear();
        await que();
        return espia.mock.calls.length;
      };
      try {
        const v = await conDeuda();
        const conTodo = async (x: Vinculado) => {
          await conCobro(x);
          await conDescuento(x);
          await resolver(await arreglo(x));
          await enviarEntrega(x);
          await proponerAcuerdo(x);
        };
        await conTodo(v);
        const antes = [
          await contar(delPanel),
          await contar(() => misContratos(v)),
        ];
        const { inquilino_id } =
          await entorno.prisma.contrato.findUniqueOrThrow({
            where: { id: v.id },
          });
        for (let i = 0; i < 2; i += 1) {
          const mas = await conDeuda();
          await conTodo(mas);
          await entorno.prisma.contrato.update({
            where: { id: mas.id },
            data: { inquilino_id },
          });
        }
        expect(await misContratos(v)).toHaveLength(3);
        expect((await delPanel()).acuerdos_por_responder.cantidad).toBe(3);
        expect([
          await contar(delPanel),
          await contar(() => misContratos(v)),
        ]).toEqual(antes);
      } finally {
        espia.mockRestore();
      }
    });
  });

  describe('cierre del mes', () => {
    const mes = ANTERIOR.slice(0, 7);
    const cierre = async (v: Vinculado) => {
      const mio = cuerpo<CierreMesDto>(
        await e.get(`/contratos/${v.id}/meses/${mes}/cierre`).expect(200),
      );
      const suyo = cuerpo<CierreMesDto>(
        await e
          .get(`/inquilino/contratos/${v.id}/meses/${mes}/cierre`, v.inquilino)
          .expect(200),
      );
      expect(suyo.huella).toBe(mio.huella);
      return mio;
    };
    const conforme = (v: Vinculado, huella: string) =>
      e
        .post(`/contratos/${v.id}/meses/${mes}/cierre/conforme`, { huella })
        .expect(200);

    /** Lo que hacía el código de main (cb8fe70): sus campos, en su orden, sin las direcciones firmadas. */
    const huellaDeMain = (c: CierreMesDto) => {
      const deMain = {
        contrato_id: c.contrato_id,
        mes: c.mes,
        arriendo: c.arriendo,
        pagos: c.pagos,
        servicios: c.servicios.map((s) => ({
          ...s,
          facturas: s.facturas.map((f) => {
            const {
              inmueble_id,
              pago_confirmado,
              foto_tipo,
              comprobante_tipo,
              ...resto
            } = f;
            expect(inmueble_id).toEqual(expect.any(String));
            expect(pago_confirmado).toEqual(expect.any(Boolean));
            expect([foto_tipo, comprobante_tipo]).toHaveLength(2);
            return resto;
          }),
        })),
        arreglos: c.arreglos,
        desacuerdos: c.desacuerdos,
      };
      return createHash('sha256')
        .update(
          JSON.stringify(deMain, (clave, valor: unknown) =>
            clave.endsWith('_url') ? undefined : valor,
          ),
        )
        .digest('hex');
    };

    it('un mes sin nada nuevo tiene la misma huella que con el código de main', async () => {
      const v = await e.existenteVinculado({ cuentas_desde: ANTERIOR });
      const unidad = v.contrato.unidad.id;
      const { inmueble_id } = await entorno.prisma.unidad.findUniqueOrThrow({
        where: { id: unidad },
      });
      await e
        .post(`/inmuebles/${inmueble_id}/unidades/${unidad}/servicios`, {
          servicios: [{ servicio: 'LUZ', modo: 'QUIEN_VIVE_AHI' }],
        })
        .expect(200);
      await entorno.prisma.servicioUnidad.updateMany({
        where: { unidad_id: unidad },
        data: { vigente_desde: new Date(ANTERIOR) },
      });
      await e
        .subir(`/contratos/${v.id}/facturas-servicio`)
        .field('servicio', 'LUZ')
        .field('mes', mes)
        .field('valor_centavos', '9000000')
        .attach('foto', archivoDePrueba('pdf', 'luz'), {
          filename: 'luz.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      await e
        .post(`/contratos/${v.id}/pagos`, {
          monto_centavos: CANON,
          fecha: enDias(0),
          medio: 'EFECTIVO',
          periodo: ANTERIOR,
        })
        .expect(201);
      const c = await cierre(v);
      expect(c.servicios[0].facturas).toHaveLength(1);
      expect(c.pagos).toHaveLength(1);
      expect(c).toMatchObject({
        descuentos: [],
        cobros: [],
        cuotas: [],
        entregas: [],
      });
      expect(c.arriendo).not.toHaveProperty('en_acuerdo');
      expect(c.huella).toBe(huellaDeMain(c));
    });

    it('trae descuentos, cobros, cuotas y entrega; lo nuevo cambia la huella que ya aceptaron', async () => {
      const v = await e.existenteVinculado({ cuentas_desde: ANTERIOR });
      const limpio = await cierre(v);
      await conforme(v, limpio.huella);

      const id = await conCobro(v);
      const { cobro_id } = (await suyos(v)).cobros_por_responder.elementos[0];
      await e
        .post(
          `/inquilino/solicitudes/${id}/cobros/${cobro_id}/respuesta`,
          { respuesta: 'ACEPTO' },
          v.inquilino,
        )
        .expect(200);
      // Nada de esto fue del mes que se cerró.
      expect((await cierre(v)).conformes.arrendador.estado).toBe('VIGENTE');

      const enElMes = new Date(`${mes}-10T15:00:00Z`);
      const acta = await enviarEntrega(v);
      await entorno.prisma.cobroArreglo.update({
        where: { id: cobro_id },
        data: { cerrado_en: enElMes },
      });
      await entorno.prisma.actaEntrega.update({
        where: { id: acta },
        data: { enviada_en: enElMes },
      });
      const c = await cierre(v);
      expect(c.conformes.arrendador.estado).toBe('CAMBIO');
      expect(c.cobros).toEqual([
        {
          cobro_id,
          solicitud_id: id,
          valor_centavos: 300_000,
          pagado_centavos: 0,
        },
      ]);
      expect(c.entregas).toEqual([
        {
          acta_id: acta,
          momento: 'ENTREGA',
          version: 1,
          estado: 'ENVIADA',
          enviada: `${mes}-10`,
          respondida: null,
        },
      ]);
    });

    it('un mes que se paga por cuotas lo dice y, al pagarlas, queda pagado', async () => {
      const v = await e.existenteVinculado({ cuentas_desde: ANTERIOR });
      const alDia = async () =>
        cuerpo<AlDiaDto>(
          await e.get(`/contratos/${v.id}/al-dia?mes=${mes}`).expect(200),
        ).arriendo;
      expect(await alDia()).toMatchObject({ estado: 'FALTA' });
      const { id, cuotas } = await proponerAcuerdo(v);
      await e
        .post(`/contratos/${v.id}/acuerdos/${id}/aceptar`, { entiendo: true })
        .expect(200);
      expect(await alDia()).toMatchObject({
        estado: 'FALTA',
        en_acuerdo: true,
        pagado_centavos: 0,
      });
      await entorno.prisma.cuotaAcuerdo.update({
        where: { id: cuotas[0].id },
        data: { vence: new Date(`${mes}-20`) },
      });
      for (const cuota of cuotas) {
        const { valor_centavos } =
          await entorno.prisma.cuotaAcuerdo.findUniqueOrThrow({
            where: { id: cuota.id },
          });
        await e
          .post(`/contratos/${v.id}/pagos`, {
            concepto: 'CUOTA_ACUERDO',
            cuota_id: cuota.id,
            monto_centavos: valor_centavos,
            fecha: enDias(0),
            medio: 'EFECTIVO',
            confirmar_duplicado: true,
          })
          .expect(201);
      }
      const c = await cierre(v);
      expect(c.arriendo).toMatchObject({
        estado: 'PAGADO',
        pagado_centavos: CANON,
      });
      expect(c.cuotas).toMatchObject([
        {
          acuerdo_id: id,
          numero: 1,
          vence: `${mes}-20`,
          estado: 'PAGADO',
        },
      ]);
    });
  });
});
