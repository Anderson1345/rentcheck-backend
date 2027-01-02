import { Client } from 'pg';
import type { InicioContratoDto } from '../src/inquilino-panel/dto/inicio-contrato.dto';
import type { ServiciosDeUnidadDto } from '../src/servicio/dto/servicio.dto';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { esperarSinCamposSensibles } from './helpers/sin-campos-sensibles';

const CANON = 1_000_000;

describe('Abrir la app con menos peticiones (BK4 J1)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(prueba.app);
  });

  const servicios = (ruta: string) =>
    e
      .post(`${ruta}/servicios`, {
        servicios: [
          { servicio: 'LUZ', modo: 'QUIEN_VIVE_AHI', numero_cuenta: '77-88' },
          { servicio: 'AGUA', modo: 'SE_REPARTE', numero_cuenta: '99' },
        ],
      })
      .expect(200);
  const rutaDeUnidad = async ({ id }: Pick<Vinculado, 'id'>) => {
    const { unidad } = await prueba.prisma.contrato.findUniqueOrThrow({
      where: { id },
      select: { unidad: { select: { id: true, inmueble_id: true } } },
    });
    return `/inmuebles/${unidad.inmueble_id}/unidades/${unidad.id}`;
  };
  const conDeuda = (meses = 3, datos: Record<string, unknown> = {}) =>
    e.existenteVinculado({ cuentas_desde: primerDiaDelMes(-meses), ...datos });
  const anotar = (v: Vinculado, datos: object) =>
    e
      .post(`/contratos/${v.id}/pagos`, {
        fecha: enDias(0),
        medio: 'EFECTIVO',
        monto_centavos: CANON,
        ...datos,
      })
      .expect(201);

  describe('GET /inquilino/contratos/:id/inicio', () => {
    /** Lo que trae, después de compararlo parte por parte con las cinco rutas. */
    const comparar = async ({ id, inquilino }: Vinculado) => {
      const ruta = `/inquilino/contratos/${id}`;
      const pedir = async (cual: string) =>
        (await e.get(cual, inquilino).expect(200)).body as unknown;
      const inicio = (await pedir(`${ruta}/inicio`)) as InicioContratoDto;
      expect(Object.keys(inicio).sort()).toEqual([
        'contrato',
        'estado_cuenta',
        'pagos',
        'panel',
        'servicios',
      ]);
      expect(inicio.contrato).toEqual(await pedir(ruta));
      expect(inicio.panel).toEqual(await pedir(`${ruta}/panel`));
      expect(inicio.estado_cuenta).toEqual(
        await pedir(`${ruta}/estado-cuenta`),
      );
      expect(inicio.pagos).toEqual(await pedir(`/pagos/mios?contratoId=${id}`));
      expect(inicio.servicios).toEqual(await pedir(`${ruta}/servicios`));
      esperarSinCamposSensibles(inicio);
      return inicio;
    };

    it('al día, con foto de la entrega, comprobante y servicios', async () => {
      const v = await e.vinculado({ fecha_inicio: enDias(0) });
      await servicios(await rutaDeUnidad(v));
      await e
        .subir(`/contratos/${v.id}/fotos-inventario`)
        .field('momento', 'ENTREGA')
        .field('zona', 'Sala')
        .attach('foto', archivoDePrueba('png', 'sala'), {
          filename: 'sala.png',
          contentType: 'image/png',
        })
        .expect(201);
      const pago = idDe(await e.reportar(v).expect(201));
      await e.patch(`/pagos/${pago}/aprobar`).expect(200);
      const inicio = await comparar(v);
      expect(inicio).toMatchObject({
        contrato: { estado: 'ACTIVO', fotos_entrega: [{ zona: 'Sala' }] },
        panel: { estado_pago: 'al_dia', periodos_vencidos: { cantidad: 0 } },
        estado_cuenta: { estadoPago: 'al_dia' },
        pagos: [{ id: pago, estado: 'APROBADO' }],
      });
      expect(inicio.contrato.fotos_entrega[0].foto_url).toBeTruthy();
      expect(inicio.pagos[0].comprobante_url).toBeTruthy();
      const actual = (servicio: string) =>
        inicio.servicios.servicios.find((s) => s.servicio === servicio)!.actual;
      // Los números de lo que no le toca pagar no los ve tampoco aquí.
      expect([
        actual('LUZ')?.numero_cuenta,
        actual('AGUA')?.numero_cuenta,
      ]).toEqual(['7788', null]);
    });

    it('uno que ya existía, con saldo de antes y en mora', async () => {
      const v = await conDeuda(2, { saldo_anterior_centavos: 300_000 });
      await anotar(v, { concepto: 'SALDO_ANTERIOR', monto_centavos: 100_000 });
      await anotar(v, { monto_centavos: 400_000 });
      expect(await comparar(v)).toMatchObject({
        contrato: { origen: 'YA_EXISTIA' },
        panel: { estado_pago: 'en_mora' },
        estado_cuenta: { saldo_anterior: { pendiente: 200_000 } },
        pagos: [{}, {}],
      });
    });

    it('con un acuerdo de pago vigente', async () => {
      const v = await conDeuda();
      const { id } = (
        await e
          .post(`/contratos/${v.id}/acuerdos`, {
            cubre: [-3, -2].map((mes) => ({
              concepto: 'CANON',
              periodo: primerDiaDelMes(mes),
            })),
            iguales: { cantidad: 2, primera: enDias(5) },
          })
          .expect(201)
      ).body as { id: string };
      await e
        .post(
          `/inquilino/contratos/${v.id}/acuerdos/${id}/aceptar`,
          { entiendo: true },
          v.inquilino,
        )
        .expect(200);
      expect((await comparar(v)).estado_cuenta.acuerdo_vigente).toMatchObject({
        id,
      });
    });

    it('con el cobro de un arreglo', async () => {
      const v = await conDeuda(0);
      const arreglo = idDe(
        await e
          .subir('/solicitudes-mantenimiento', v.inquilino)
          .field('unidadId', v.contrato.unidad.id)
          .field('descripcion', 'Se dañó la chapa de la puerta')
          .field('urgencia', 'MEDIO')
          .expect(201),
      );
      await e
        .patch(`/solicitudes-mantenimiento/${arreglo}`, {
          costo_centavos: 600_000,
        })
        .expect(200);
      const { cobros } = (
        await e
          .post(`/solicitudes-mantenimiento/${arreglo}/cobros`, {
            valor_centavos: 300_000,
            motivo: 'Se dañó por un golpe',
          })
          .expect(201)
      ).body as { cobros: { id: string }[] };
      await e
        .post(
          `/inquilino/solicitudes/${arreglo}/cobros/${cobros[0].id}/respuesta`,
          { respuesta: 'ACEPTO' },
          v.inquilino,
        )
        .expect(200);
      expect((await comparar(v)).estado_cuenta.otros_cobros).toMatchObject([
        { pendiente: 300_000 },
      ]);
    });

    it('terminado y con deuda, y uno que todavía no empieza', async () => {
      const cerrado = await conDeuda();
      await prueba.prisma.contrato.update({
        where: { id: cerrado.id },
        data: { estado: 'VENCIDO', fecha_fin: new Date(enDias(-1)) },
      });
      const { panel } = await comparar(cerrado);
      expect(panel).toMatchObject({ contratoFinalizado: true });
      expect(
        'periodos_vencidos' in panel && panel.periodos_vencidos.cantidad,
      ).toBeGreaterThan(1);

      const futuro = await e.vinculado({
        fecha_inicio: enDias(10),
        fecha_fin: enDias(375),
      });
      expect((await comparar(futuro)).panel).toMatchObject({
        programado: true,
      });
    });

    it('de otra persona, sin vincular, cancelado o inventado: el mismo 404', async () => {
      const v = await conDeuda(0);
      const sinVincular = await e.contrato();
      const cancelado = await e.vinculado();
      await prueba.prisma.contrato.update({
        where: { id: cancelado.id },
        data: { estado: 'CANCELADO' },
      });
      const ver = (id: string, token: string) =>
        e.get(`/inquilino/contratos/${id}/inicio`, token).expect(404);
      const respuestas = [
        await ver(v.id, cancelado.inquilino),
        await ver(sinVincular.id, v.inquilino),
        await ver(cancelado.id, cancelado.inquilino),
        await ver('11111111-1111-4111-8111-111111111111', v.inquilino),
      ].map(({ body }) => body as unknown);
      for (const r of respuestas) expect(r).toEqual(respuestas[0]);
      await e.get(`/inquilino/contratos/${v.id}/inicio`).expect(401);
    });
  });

  describe('GET /inmuebles/:inmuebleId/servicios', () => {
    const unidad = async (inmueble: string, nombre: string) =>
      idDe(
        await e
          .post(`/inmuebles/${inmueble}/unidades`, {
            nombre,
            tipo: 'LOCAL',
            uso_permitido: 'COMERCIAL',
            canon_base_centavos: CANON,
            acepta_mascotas: false,
          })
          .expect(201),
      );
    const contar = async (que: () => PromiseLike<unknown>) => {
      const espia = jest.spyOn(Client.prototype, 'query');
      try {
        await que();
        return espia.mock.calls.length;
      } finally {
        espia.mockRestore();
      }
    };

    it('cada unidad, igual que en su ruta, y las mismas consultas con una que con seis', async () => {
      const suelto = (await rutaDeUnidad(await e.contrato())).split('/');
      const [inmueble, primera] = [suelto[2], suelto[4]];
      const ruta = `/inmuebles/${inmueble}`;
      await servicios(`${ruta}/unidades/${primera}`);
      const pedir = () => e.get(`${ruta}/servicios`).expect(200);
      const conUna = await contar(pedir);
      const ids = [primera];
      for (const nombre of ['B', 'C', 'D', 'E', 'F']) {
        ids.push(await unidad(inmueble, `Local ${nombre}`));
      }
      await servicios(`${ruta}/unidades/${ids[3]}`);
      await e
        .post(`${ruta}/unidades/${ids[3]}/servicios`, {
          servicios: [{ servicio: 'LUZ', modo: 'VA_EN_EL_ARRIENDO' }],
          desde: primerDiaDelMes(1).slice(0, 7),
        })
        .expect(200);
      expect(await contar(pedir)).toBe(conUna);

      const todas = (await pedir()).body as ServiciosDeUnidadDto[];
      expect(todas.map((u) => u.unidad_id)).toEqual(ids);
      for (const una of todas) {
        const suya = await e
          .get(`${ruta}/unidades/${una.unidad_id}/servicios`)
          .expect(200);
        expect(una).toEqual(suya.body);
      }
      expect(
        todas[3].servicios.find((s) => s.servicio === 'LUZ')?.proximos,
      ).toHaveLength(1);
    });

    it('el de otra persona y uno inventado: el mismo 404', async () => {
      const ruta = await rutaDeUnidad(await e.contrato());
      const otro = await Escenario.crear(prueba.app, 'Otra Persona');
      const ajeno = await otro
        .get(`/inmuebles/${ruta.split('/')[2]}/servicios`)
        .expect(404);
      const inventado = await otro
        .get('/inmuebles/11111111-1111-4111-8111-111111111111/servicios')
        .expect(404);
      expect(ajeno.body).toEqual(inventado.body);
    });
  });
});
