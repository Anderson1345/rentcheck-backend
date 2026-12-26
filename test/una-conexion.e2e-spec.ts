import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { InmuebleService } from '../src/inmueble/inmueble.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketEnMemoria } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { crearInmueble } from './helpers/crear-datos.helper';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

/**
 * El servidor completo con UNA conexión (BK3 H1). Si una transacción espera al cliente de afuera nadie se la puede dar:
 * la petición se traba y falla. Además, nada del almacén se llama con una transacción abierta.
 */
describe('Con una sola conexión nada se traba (BK3 H1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let bucket: BucketEnMemoria;
  let e: Escenario;
  const abiertas = new Set<unknown>();
  const conTransaccionAbierta: string[] = [];
  /** De a una petición: con varias a la vez, la transacción abierta puede ser de otra. */
  let deAUna = true;
  const vigilar = (que: string) => {
    if (deAUna && abiertas.size > 0) conTransaccionAbierta.push(que);
  };
  const aLaVez = async <T>(peticiones: PromiseLike<T>[]): Promise<T[]> => {
    deAUna = false;
    try {
      return await Promise.all(peticiones);
    } finally {
      deAUna = true;
    }
  };

  beforeAll(async () => {
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL ?? '',
        max: 1,
      }),
    });
    const cliente = Client.prototype as unknown as {
      query: (...args: unknown[]) => unknown;
    };
    const consultar = cliente.query;
    jest.spyOn(cliente, 'query').mockImplementation(function (
      this: unknown,
      ...args: unknown[]
    ) {
      const que = args[0] as string | { text: string };
      const sql = typeof que === 'string' ? que : que.text;
      if (/^BEGIN/i.test(sql)) abiertas.add(this);
      if (/^(COMMIT|ROLLBACK)/i.test(sql)) abiertas.delete(this);
      return consultar.apply(this, args);
    });

    bucket = new BucketEnMemoria();
    for (const metodo of [
      'subirArchivo',
      'eliminarArchivo',
      'descargarArchivo',
      'generarUrlFirmada',
    ] as const) {
      const original = bucket[metodo].bind(bucket) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      bucket[metodo] = ((...args: unknown[]) => {
        vigilar(metodo);
        return original(...args);
      }) as never;
    }

    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AlmacenamientoService)
      .useValue(bucket)
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(app);
    await app.init();
    await limpiarBd(prisma);
    e = await Escenario.crear(app);
  });
  afterAll(async () => {
    try {
      await limpiarBd(prisma);
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });
  afterEach(() => {
    expect(conTransaccionAbierta.splice(0)).toEqual([]);
    expect(abiertas.size).toBe(0);
  });

  const cuerpo = <T>(r: { body: unknown }) => r.body as T;
  const foto = [
    archivoDePrueba('png', 'foto'),
    { filename: 'foto.png', contentType: 'image/png' },
  ] as const;

  it('crear un inmueble arma la respuesta con la transacción cerrada', async () => {
    const servicio = InmuebleService.prototype as unknown as {
      exponerUrlFirmadaInmueble: (...args: unknown[]) => Promise<unknown>;
    };
    const original = servicio.exponerUrlFirmadaInmueble;
    const espia = jest
      .spyOn(servicio, 'exponerUrlFirmadaInmueble')
      .mockImplementation(function (this: unknown, ...args: unknown[]) {
        vigilar('armar la respuesta');
        return original.apply(this, args) as Promise<unknown>;
      });
    try {
      await crearInmueble(app, e.token, 'UNA-1');
      expect(espia).toHaveBeenCalledTimes(1);
    } finally {
      espia.mockRestore();
    }
    const creados = await aLaVez(
      ['UNA-2', 'UNA-3', 'UNA-4'].map((matricula) =>
        crearInmueble(app, e.token, matricula),
      ),
    );
    expect(creados.every((i) => i.unidades.length === 1)).toBe(true);
  });

  it('registrar un arriendo que ya existía, con persona nueva o conocida', async () => {
    const r = await aLaVez([e.existente(), e.existente()]);
    expect(r.map((x) => x.status)).toEqual([201, 201]);
    const { inquilino_id } = await prisma.contrato.findUniqueOrThrow({
      where: { id: idDe(r[0]) },
    });
    await e.existente({ inquilino_nuevo: undefined, inquilino_id }).expect(201);
  });

  it('de «Mi arriendo» a un contrato: invitar, tomar, anular y responder', async () => {
    const v = await e.vinculado();
    const yo = v.inquilino;
    const ruta = '/inquilino/mi-arriendo';
    const id = idDe(
      await e
        .post(
          ruta,
          {
            lugar: 'Mi apartamento',
            valor_centavos: 1_000_000,
            dia_pago: 5,
            desde: primerDiaDelMes(-1).slice(0, 7),
          },
          yo,
        )
        .expect(201),
    );
    const pago = idDe(
      await e
        .subir(`${ruta}/${id}/pagos`, yo)
        .field('mes', primerDiaDelMes(-1).slice(0, 7))
        .field('valor_centavos', '1000000')
        .field('fecha', enDias(0))
        .field('medio', 'EFECTIVO')
        .attach('foto', ...foto)
        .expect(201),
    );
    await e
      .subir(`${ruta}/${id}/fotos`, yo)
      .field('espacio', 'Cocina')
      .attach('foto', ...foto)
      .expect(201);
    const tomada = async () => {
      const { id: invitacion, url } = cuerpo<{ id: string; url: string }>(
        await e
          .post(
            `${ruta}/${id}/invitaciones`,
            { con_fotos: true, con_danos: true },
            yo,
          )
          .expect(201),
      );
      const codigo = url.split('/i/')[1];
      await e.post('/invitaciones-arriendo/abrir', { codigo }).expect(200);
      await e
        .post(`/invitaciones-arriendo/${invitacion}/tomar`, {
          ...e.cuerpoExistente({ cuentas_desde: primerDiaDelMes(-1) }),
          codigo,
          pagos_recibidos: [pago],
        })
        .expect(200);
      return `${ruta}/${id}/invitaciones/${invitacion}`;
    };
    await e.post(`${await tomada()}/anular`, {}, yo).expect(200);
    const invitacion = await tomada();
    const { propuesta } = cuerpo<{ propuesta: { huella: string } }>(
      await e.get(invitacion, yo).expect(200),
    );
    await e
      .post(
        `${invitacion}/respuesta`,
        { respuesta: 'ES_QUIEN_ME_ARRIENDA', huella: propuesta.huella },
        yo,
      )
      .expect(200)
      .expect((r) => expect(r.body).toMatchObject({ estado: 'ACEPTADA' }));
  });

  it('pagos y arreglos: reportar, aprobar, anotar, anular, cobrar y perdonar, varios a la vez', async () => {
    const v: Vinculado = await e.existenteVinculado();
    const arreglo = idDe(
      await e
        .subir('/solicitudes-mantenimiento', v.inquilino)
        .field('unidadId', v.contrato.unidad.id)
        .field('descripcion', 'Se dañó la chapa')
        .field('urgencia', 'MEDIO')
        .attach('adjunto', ...foto)
        .expect(201),
    );
    const base = `/solicitudes-mantenimiento/${arreglo}`;
    await e.patch(base, { costo_centavos: 300_000 }).expect(200);
    await e
      .subir(`${base}/seguimientos`)
      .field('tipo', 'FOTO')
      .attach('archivo', ...foto)
      .expect(201);
    const [{ id: cobro }] = cuerpo<{ cobros: { id: string }[] }>(
      await e
        .post(`${base}/cobros`, { valor_centavos: 300_000, motivo: 'Un golpe' })
        .expect(201),
    ).cobros;
    await e
      .post(
        `/inquilino/solicitudes/${arreglo}/cobros/${cobro}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    const delCobro = { concepto: 'ARREGLO', cobro_arreglo_id: cobro };
    const pago = idDe(
      await e
        .reportar(v, { ...delCobro, monto_centavos: '100000' })
        .expect(201),
    );
    await e.patch(`/pagos/${pago}/aprobar`).expect(200);
    const anotado = await e
      .post(`/contratos/${v.id}/pagos`, {
        fecha: enDias(0),
        medio: 'TRANSFERENCIA',
        periodo: primerDiaDelMes(),
        monto_centavos: 1_000_000,
      })
      .expect(201);
    const r = await aLaVez<{ status: number }>([
      e.post(`${base}/cobros/${cobro}/perdonar`, { entiendo: true }),
      e.post(`/pagos/${idDe(anotado)}/anular`, { motivo: 'VALOR_EQUIVOCADO' }),
      e.get('/pagos'),
      e.get(base),
      e.get('/pagos/mios', v.inquilino),
    ]);
    expect(r.map((x) => x.status)).toEqual(Array(5).fill(200));
  });
});
