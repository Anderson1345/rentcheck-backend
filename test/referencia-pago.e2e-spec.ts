import { HttpStatus, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { referenciaPago } from '../src/common/referencia-pago.util';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { archivoDePrueba } from './helpers/archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

// La referencia de pago (P1-B1) es una función del contrato y del período: la misma en cada llamada,
// en cada endpoint donde se muestra y distinta entre períodos y entre contratos. Con reloj falso.
const AHORA = new Date('2027-03-15T17:00:00.000Z');
function instalarReloj(): void {
  jest.useFakeTimers({
    now: AHORA,
    advanceTimers: true,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

const OK: number = HttpStatus.OK;
const CREADO: number = HttpStatus.CREATED;
const FORMATO =
  /^REF-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{5}-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{5}$/;

interface PeriodoCuenta {
  periodo: string;
  fechaLimite: string;
  estado: string;
  referencia: string;
  [clave: string]: unknown;
}

interface PagoVisto {
  id: string;
  periodo: string;
  referencia: string;
  [clave: string]: unknown;
}

describe('Referencia de pago por período (e2e, P1-B1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let secreto: string;
  let contador = 0;

  beforeEach(async () => {
    instalarReloj();
    prisma = new PrismaService();
    await prisma.$connect();
    await limpiarBd(prisma);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configurarApp(app);
    secreto = moduleFixture.get(ConfigService).getOrThrow<string>('JWT_SECRET');
    await app.init();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
    await prisma.$disconnect();
  });

  afterAll(async () => {
    jest.useRealTimers();
    await prisma.$connect();
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  const get = (token: string, ruta: string) =>
    request(app.getHttpServer())
      .get(ruta)
      .set('Authorization', `Bearer ${token}`);

  async function escenario() {
    contador += 1;
    const registro = await registrarArrendador(
      app,
      `Arrendador ref ${contador}`,
      `ref-${contador}@correo.com`,
    );
    const arr = registro.access_token;
    const ficha = await crearInquilino(app, arr);
    const inmueble = await crearInmueble(app, arr, `REF-${contador}`);
    const contrato = await crearContrato(
      app,
      arr,
      inmueble.unidades[0].id,
      ficha.id,
      {
        fecha_inicio: enDias(-75),
        fecha_fin: enDias(290),
      },
    );
    const inq = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      `ref-inq-${contador}@correo.com`,
    );
    return { arr, inq, contratoId: contrato.id };
  }

  const estadoCuenta = async (inq: string, contratoId: string) =>
    (
      (
        await get(
          inq,
          `/inquilino/contratos/${contratoId}/estado-cuenta`,
        ).expect(OK)
      ).body as { periodos: PeriodoCuenta[] }
    ).periodos;

  async function reportar(inq: string, contratoId: string, periodo: string) {
    const respuesta = await request(app.getHttpServer())
      .post('/pagos')
      .set('Authorization', `Bearer ${inq}`)
      .field('contratoId', contratoId)
      .field('monto_centavos', '1000000')
      .field('fecha_reportada', enDias(0))
      .field('periodo', periodo.slice(0, 10))
      .attach('comprobante', archivoDePrueba('png', 'comprobante'), {
        filename: 'c.png',
        contentType: 'image/png',
      })
      .expect(CREADO);
    return respuesta.body as PagoVisto;
  }

  it('cada período del estado de cuenta del inquilino trae su referencia, distinta entre períodos', async () => {
    const { inq, contratoId } = await escenario();
    const periodos = await estadoCuenta(inq, contratoId);
    expect(periodos.length).toBeGreaterThan(1);
    for (const p of periodos) {
      expect(p.referencia).toMatch(FORMATO);
      expect(p.referencia).toBe(
        referenciaPago(secreto, contratoId, new Date(p.periodo)),
      );
    }
    expect(new Set(periodos.map((p) => p.referencia)).size).toBe(
      periodos.length,
    );
  });

  it('el alias mi-contrato/estado-cuenta trae las mismas referencias', async () => {
    const { inq, contratoId } = await escenario();
    const porId = await estadoCuenta(inq, contratoId);
    const alias = (
      await get(inq, '/inquilino/mi-contrato/estado-cuenta').expect(OK)
    ).body as {
      periodos: PeriodoCuenta[];
    };
    expect(alias.periodos.map((p) => p.referencia)).toEqual(
      porId.map((p) => p.referencia),
    );
  });

  it('dos llamadas devuelven la misma referencia para el mismo contrato y período', async () => {
    const { inq, contratoId } = await escenario();
    const primera = await estadoCuenta(inq, contratoId);
    const segunda = await estadoCuenta(inq, contratoId);
    expect(segunda.map((p) => p.referencia)).toEqual(
      primera.map((p) => p.referencia),
    );
  });

  it('otro contrato, aunque sea el mismo mes, tiene otra referencia', async () => {
    const uno = await escenario();
    const otro = await escenario();
    const deUno = await estadoCuenta(uno.inq, uno.contratoId);
    const deOtro = await estadoCuenta(otro.inq, otro.contratoId);
    expect(deUno[0].periodo).toBe(deOtro[0].periodo);
    expect(deUno[0].referencia).not.toBe(deOtro[0].referencia);
  });

  it('el panel ACTIVO usa la misma referencia que el estado de cuenta en proximo_periodo y en los vencidos', async () => {
    const { inq, contratoId } = await escenario();
    const porPeriodo = new Map(
      (await estadoCuenta(inq, contratoId)).map((p) => [
        p.periodo.slice(0, 10),
        p.referencia,
      ]),
    );
    const panel = (
      await get(inq, `/inquilino/contratos/${contratoId}/panel`).expect(OK)
    ).body as {
      proximo_periodo: { periodo: string; referencia: string };
      periodos_vencidos: {
        periodos: Array<{ periodo: string; referencia: string }>;
      };
    };
    expect(panel.proximo_periodo.referencia).toBe(
      porPeriodo.get(panel.proximo_periodo.periodo.slice(0, 10)),
    );
    expect(panel.periodos_vencidos.periodos.length).toBeGreaterThan(0);
    for (const p of panel.periodos_vencidos.periodos) {
      expect(p.referencia).toBe(porPeriodo.get(p.periodo.slice(0, 10)));
    }
  });

  it('cada pago trae la referencia de su período en todos los endpoints que lo muestran', async () => {
    const { arr, inq, contratoId } = await escenario();
    const periodos = await estadoCuenta(inq, contratoId);
    const periodoPagado = periodos[0];
    const esperada = periodoPagado.referencia;

    const creado = await reportar(inq, contratoId, periodoPagado.periodo);
    expect(creado.referencia).toBe(esperada);

    const mios = (await get(inq, '/pagos/mios').expect(OK)).body as PagoVisto[];
    expect(mios).toHaveLength(1);
    expect(mios[0].referencia).toBe(esperada);

    const miosDelContrato = (
      await get(inq, `/pagos/mios?contratoId=${contratoId}`).expect(OK)
    ).body as PagoVisto[];
    expect(miosDelContrato[0].referencia).toBe(esperada);

    const lista = (await get(arr, '/pagos').expect(OK)).body as PagoVisto[];
    expect(lista[0].referencia).toBe(esperada);

    const uno = (await get(arr, `/pagos/${creado.id}`).expect(OK))
      .body as PagoVisto;
    expect(uno.referencia).toBe(esperada);

    const aprobado = (
      await request(app.getHttpServer())
        .patch(`/pagos/${creado.id}/aprobar`)
        .set('Authorization', `Bearer ${arr}`)
        .expect(OK)
    ).body as PagoVisto;
    expect(aprobado.referencia).toBe(esperada);
  });

  it('un segundo comprobante del mismo período conserva la referencia; otro período, otra', async () => {
    const { inq, contratoId } = await escenario();
    const periodos = await estadoCuenta(inq, contratoId);
    const primero = await reportar(inq, contratoId, periodos[0].periodo);
    const reemplazo = await reportar(inq, contratoId, periodos[0].periodo);
    const siguiente = await reportar(inq, contratoId, periodos[1].periodo);
    expect(reemplazo.referencia).toBe(primero.referencia);
    expect(siguiente.referencia).not.toBe(primero.referencia);
    expect(siguiente.referencia).toBe(periodos[1].referencia);
  });

  it('el pago repetido con la misma clave de idempotencia devuelve la misma referencia', async () => {
    const { inq, contratoId } = await escenario();
    const periodos = await estadoCuenta(inq, contratoId);
    const enviar = () =>
      request(app.getHttpServer())
        .post('/pagos')
        .set('Authorization', `Bearer ${inq}`)
        .set('Idempotency-Key', 'clave-ref-1')
        .field('contratoId', contratoId)
        .field('monto_centavos', '1000000')
        .field('fecha_reportada', enDias(0))
        .field('periodo', periodos[0].periodo.slice(0, 10))
        .attach('comprobante', archivoDePrueba('png', 'comprobante'), {
          filename: 'c.png',
          contentType: 'image/png',
        });
    const original = (await enviar().expect(CREADO)).body as PagoVisto;
    const repetido = (await enviar()).body as PagoVisto;
    expect(repetido.id).toBe(original.id);
    expect(repetido.referencia).toBe(original.referencia);
    expect(repetido.referencia).toMatch(FORMATO);
  });
});
