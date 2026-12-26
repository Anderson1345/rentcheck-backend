import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { recordarVisitasDeHoy } from '../src/conversacion/visita/recordar-visitas';
import { PrismaService } from '../src/prisma/prisma.service';
import { Conversando, elDia, enHoras } from './conversacion.datos';
import { type AppDePrueba, BucketEnMemoria } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

/** Como `una-conexion`: si una transacción usa el cliente de afuera, o espera algo que nadie le puede dar, se traba. */
describe('Conversar con una sola conexión a la base (BK3 H5)', () => {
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

  it('preguntar, escribir, compartir, proponer, escoger, recordar, leer y cerrar, varios a la vez', async () => {
    const e = await Escenario.crear(app);
    const prueba = { app, prisma } as unknown as AppDePrueba;
    const c = await Conversando.crear(prueba, e);
    const visita = await c.propuesta([elDia(1).toISOString()]);
    const estados = await Promise.all([
      c.escribir('busca', 'uno').then((x) => x.status),
      c.escribir('arrienda', 'dos').then((x) => x.status),
      c.post('busca', '/whatsapp').then((x) => x.status),
      c.post('arrienda', '/leida').then((x) => x.status),
      c.escoger(visita).then((x) => x.status),
      e.get('/conversaciones').then((x) => x.status),
      e.get('/inquilino/conversaciones', c.persona.token).then((x) => x.status),
    ]);
    expect(estados).toEqual([201, 201, 200, 200, 200, 200, 200]);
    expect(
      await recordarVisitasDeHoy(prisma as PrismaService, elDia(1, 5)),
    ).toBe(1);
    await c.cancelar('busca', visita).expect(200);
    await c.proponer([enHoras(30)]).expect(201);
    await c.post('arrienda', '/cerrar').expect(200);
    expect((await c.ver('busca')).estado).toBe('CERRADA');
  });
});
