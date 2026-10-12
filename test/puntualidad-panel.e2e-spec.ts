import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EstadoPago } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { sumarDiasUTC } from '../src/common/fechas-contrato.util';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias, fechaISO } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

// B-87: puntualidad { a_tiempo, total } en el panel del inquilino (ACTIVO y cerrado). Con reloj falso: hoy es
// el 15/03/2027 (Bogotá) y los períodos salen del propio estado de cuenta, así que nada depende del día
// en que se corra.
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
const CANON = 1_000_000;

type Caso = 'ACTIVO' | 'VENCIDO' | 'TERMINADO' | 'PROGRAMADO';

interface PeriodoCuenta {
  periodo: string;
  fechaLimite: string;
  canonVigenteCentavos: number;
  estado: string;
}

interface Panel {
  puntualidad?: { a_tiempo: number; total: number };
  [clave: string]: unknown;
}

describe('Puntualidad en el panel del inquilino (e2e, B-87)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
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

  /** Contrato en el estado pedido, con tres períodos ya vencidos (enero, febrero y marzo de 2027). */
  async function montar(caso: Caso) {
    contador += 1;
    const registro = await registrarArrendador(
      app,
      `Arrendador puntualidad ${contador}`,
      `puntualidad-${contador}@correo.com`,
    );
    const arr = registro.access_token;
    const ficha = await crearInquilino(app, arr);
    const inmueble = await crearInmueble(app, arr, `PUNT-${contador}`);
    const programado = caso === 'PROGRAMADO';
    const contrato = await crearContrato(
      app,
      arr,
      inmueble.unidades[0].id,
      ficha.id,
      programado
        ? { fecha_inicio: enDias(10), fecha_fin: enDias(375) }
        : {
            fecha_inicio: enDias(-75),
            fecha_fin: enDias(290),
            canon_centavos: CANON,
          },
    );
    const inq = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      `puntualidad-inq-${contador}@correo.com`,
    );

    if (caso === 'VENCIDO') {
      await prisma.contrato.update({
        where: { id: contrato.id },
        data: { estado: 'VENCIDO', fecha_fin: new Date(enDias(-2)) },
      });
    }
    if (caso === 'TERMINADO') {
      await prisma.contrato.update({
        where: { id: contrato.id },
        data: {
          estado: 'TERMINADO_ANTICIPADAMENTE',
          terminacionAnticipadaSolicitada: true,
          terminacionAnticipadaSolicitadaPor: 'ARRENDADOR',
          terminacionAnticipadaSolicitadaEn: new Date(),
          terminacionAnticipadaMotivo: 'Mutuo acuerdo',
          terminacionAnticipadaConfirmadaEn: new Date(),
          terminacion_fecha_efectiva: new Date(enDias(-2)),
          terminacion_confirmada_por: 'INQUILINO',
        },
      });
    }

    const periodos = programado
      ? []
      : (
          (await get(arr, `/contratos/${contrato.id}/estado-cuenta`).expect(OK))
            .body as { periodos: PeriodoCuenta[] }
        ).periodos;
    return {
      arr,
      inq,
      contratoId: contrato.id,
      arrendadorId: registro.arrendador.id,
      periodos,
    };
  }

  type Escenario = Awaited<ReturnType<typeof montar>>;

  /** Pago del período `p`, reportado `desplazamiento` días respecto de su fecha límite. */
  function pagar(
    e: Escenario,
    p: PeriodoCuenta,
    desplazamiento: number,
    extra: { monto?: number; estado?: EstadoPago } = {},
  ) {
    return prisma.pago.create({
      data: {
        arrendador_id: e.arrendadorId,
        contrato_id: e.contratoId,
        monto_centavos: extra.monto ?? p.canonVigenteCentavos,
        fecha_reportada: sumarDiasUTC(new Date(p.fechaLimite), desplazamiento),
        periodo: new Date(p.periodo),
        estado: extra.estado ?? EstadoPago.APROBADO,
      },
    });
  }

  const panel = async (e: Escenario) =>
    (await get(e.inq, `/inquilino/contratos/${e.contratoId}/panel`).expect(OK))
      .body as Panel;

  it('los tres períodos de la prueba están vencidos y el de hoy no cuenta (reloj falso: 15/03/2027)', async () => {
    const e = await montar('ACTIVO');
    expect(e.periodos.map((p) => fechaISO(new Date(p.fechaLimite)))).toEqual([
      '2027-01-05',
      '2027-02-05',
      '2027-03-05',
      '2027-04-05',
    ]);
    expect(e.periodos[3].estado).toBe('PENDIENTE');
  });

  describe.each<[string, Caso]>([
    ['ACTIVO', 'ACTIVO'],
    ['cerrado VENCIDO', 'VENCIDO'],
    ['cerrado TERMINADO', 'TERMINADO'],
  ])('%s', (_nombre, caso) => {
    it('uno a tiempo, uno tarde y uno sin pagar: { a_tiempo: 1, total: 3 }', async () => {
      const e = await montar(caso);
      expect(e.periodos).toHaveLength(caso === 'ACTIVO' ? 4 : 3);
      await pagar(e, e.periodos[0], -1); // a tiempo
      await pagar(e, e.periodos[1], 3); // tarde
      expect((await panel(e)).puntualidad).toEqual({ a_tiempo: 1, total: 3 });
    });

    it('todo a tiempo, incluido un pago por adelantado y uno el mismo día', async () => {
      const e = await montar(caso);
      await pagar(e, e.periodos[0], -20); // por adelantado
      await pagar(e, e.periodos[1], 0); // el mismo día de la fecha límite
      await pagar(e, e.periodos[2], -1);
      expect((await panel(e)).puntualidad).toEqual({ a_tiempo: 3, total: 3 });
    });

    it('un período con un comprobante en revisión no cuenta ni en total ni a tiempo', async () => {
      const e = await montar(caso);
      await pagar(e, e.periodos[0], -1);
      await pagar(e, e.periodos[1], 2);
      await pagar(e, e.periodos[2], 1, { estado: EstadoPago.PENDIENTE });
      expect((await panel(e)).puntualidad).toEqual({ a_tiempo: 1, total: 2 });
    });

    it('un período parcial cuenta en total y no a tiempo', async () => {
      const e = await montar(caso);
      await pagar(e, e.periodos[0], -1);
      await pagar(e, e.periodos[1], -1);
      await pagar(e, e.periodos[2], -2, { monto: 300_000 });
      expect((await panel(e)).puntualidad).toEqual({ a_tiempo: 2, total: 3 });
    });

    it('pago en dos partes: manda la fecha del pago que completa el canon', async () => {
      const e = await montar(caso);
      await pagar(e, e.periodos[0], -3, { monto: 600_000 });
      await pagar(e, e.periodos[0], 4, { monto: 400_000 }); // completa tarde
      await pagar(e, e.periodos[1], -4, { monto: 500_000 });
      await pagar(e, e.periodos[1], 0, { monto: 500_000 }); // completa a tiempo
      await pagar(e, e.periodos[2], -1);
      expect((await panel(e)).puntualidad).toEqual({ a_tiempo: 2, total: 3 });
    });

    it('los pagos rechazados, reemplazados o pendientes no fijan la fecha: solo el aprobado', async () => {
      const e = await montar(caso);
      await pagar(e, e.periodos[0], -10, { estado: EstadoPago.RECHAZADO });
      await pagar(e, e.periodos[0], -9, { estado: EstadoPago.REEMPLAZADO });
      await pagar(e, e.periodos[0], 6); // el único aprobado llega tarde
      await pagar(e, e.periodos[1], -1);
      await pagar(e, e.periodos[2], -1);
      expect((await panel(e)).puntualidad).toEqual({ a_tiempo: 2, total: 3 });
    });

    it('la forma del resto del panel no cambia: solo se suma puntualidad', async () => {
      const e = await montar(caso);
      const cuerpo = await panel(e);
      const claves = Object.keys(cuerpo).sort();
      if (caso === 'ACTIVO') {
        expect(claves).toEqual([
          'canon_vigente_centavos',
          'contrato_id',
          'dias_restantes',
          'estado',
          'estado_pago',
          'fecha_fin',
          'periodos_vencidos',
          'proximo_periodo',
          'puntualidad',
        ]);
      } else {
        expect(claves).toEqual([
          'contratoFinalizado',
          'estado',
          'periodos_vencidos',
          'puntualidad',
        ]);
      }
      expect(Object.keys(cuerpo.puntualidad ?? {}).sort()).toEqual([
        'a_tiempo',
        'total',
      ]);
    });
  });

  it('sin ningún período vencido (contrato que empieza hoy): { a_tiempo: 0, total: 0 }', async () => {
    contador += 1;
    const registro = await registrarArrendador(
      app,
      `Arrendador puntualidad ${contador}`,
      `puntualidad-${contador}@correo.com`,
    );
    const ficha = await crearInquilino(app, registro.access_token);
    const inmueble = await crearInmueble(
      app,
      registro.access_token,
      `PUNT-${contador}`,
    );
    const contrato = await crearContrato(
      app,
      registro.access_token,
      inmueble.unidades[0].id,
      ficha.id,
      { fecha_inicio: enDias(0), fecha_fin: enDias(364) },
    );
    const inq = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      `puntualidad-inq-${contador}@correo.com`,
    );
    const cuerpo = (
      await get(inq, `/inquilino/contratos/${contrato.id}/panel`).expect(OK)
    ).body as Panel;
    expect(cuerpo.puntualidad).toEqual({ a_tiempo: 0, total: 0 });
  });

  it('el panel PROGRAMADO queda exactamente como antes, sin puntualidad', async () => {
    const e = await montar('PROGRAMADO');
    const cuerpo = await panel(e);
    expect(cuerpo).not.toHaveProperty('puntualidad');
    expect(cuerpo).toEqual({
      contratoFinalizado: false,
      programado: true,
      estado: 'PROGRAMADO',
      fecha_inicio: `${enDias(10)}T00:00:00.000Z`,
      fecha_fin: `${enDias(375)}T00:00:00.000Z`,
    });
  });

  it('un contrato ajeno responde 404 también en el panel', async () => {
    const uno = await montar('ACTIVO');
    const otro = await montar('ACTIVO');
    await get(otro.inq, `/inquilino/contratos/${uno.contratoId}/panel`).expect(
      HttpStatus.NOT_FOUND,
    );
  });
});
