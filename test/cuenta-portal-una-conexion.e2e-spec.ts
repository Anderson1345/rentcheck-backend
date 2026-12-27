import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { Conversando } from './conversacion.datos';
import { quienBusca } from './helpers/anuncio.helper';
import { type AppDePrueba, BucketEnMemoria } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

/** Como `una-conexion`: si una transacción usa el cliente de afuera, se traba. */
describe('Mis datos, la baja y las tareas del día con una sola conexión (BK3 H8)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL ?? '',
        max: 1,
      }),
    });
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AlmacenamientoService)
      .useValue(new BucketEnMemoria())
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(app);
    await app.init();
    await limpiarBd(prisma);
  });
  afterAll(async () => {
    try {
      await limpiarBd(prisma);
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it('las dos personas, a la vez', async () => {
    const e = await Escenario.crear(app);
    const prueba = { app, prisma } as unknown as AppDePrueba;
    const persona = await quienBusca(e);
    const c = await Conversando.crear(prueba, e, { persona });
    await c.propuesta();
    await Conversando.crear(prueba, e, { persona });
    await c.post('busca', '/bloqueo').expect(200);
    const estados = await Promise.all([
      e.get('/cuenta/mis-datos').then((r) => r.status),
      e.get('/cuenta/mis-datos', persona.token).then((r) => r.status),
      e.get('/inquilino/bloqueos', persona.token).then((r) => r.status),
    ]);
    expect(estados).toEqual([200, 200, 200]);
    const tareas = await app
      .get(AlertaSchedulerService)
      .ejecutarTareasDiarias();
    expect(tareas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tarea: 'limpieza', estado: 'ok' }),
      ]),
    );
    expect(
      await Promise.all([
        e
          .post('/cuenta/baja', { contrasena: 'clave123', entiendo: true })
          .then((r) => r.status),
        e
          .post(
            '/cuenta/baja',
            { contrasena: 'clave1234', entiendo: true },
            persona.token,
          )
          .then((r) => r.status),
      ]),
    ).toEqual([200, 200]);
    expect(
      await prisma.conversacion.count({ where: { estado: 'ABIERTA' } }),
    ).toBe(0);
  });
});
