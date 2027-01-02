import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { ConHistoria } from './historial-compartido.datos';
import { type AppDePrueba, BucketEnMemoria } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';
import { Terminado } from './opinion.datos';

/** El servidor completo con UNA conexión: si algo espera al cliente de afuera dentro de una transacción, se traba. */
describe('Opiniones e historial con una sola conexión (BK4 J4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let prueba: AppDePrueba;

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL ?? '',
        max: 1,
      }),
    });
    const bucket = new BucketEnMemoria();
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
    prueba = {
      app,
      bucket,
      prisma: prisma as PrismaService,
      cerrar: () => app.close(),
    };
  });
  afterAll(async () => {
    try {
      await limpiarBd(prisma);
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it('opinar, responder, retirar y publicar, de a uno y a la vez', async () => {
    const e = await Escenario.crear(app);
    const t = await Terminado.crear(prueba, e);
    const juntas = await Promise.all([
      t.opinar('vive'),
      t.opinar('arrienda'),
      t.get('vive', '/opinion'),
      t.get('arrienda', '/opinion'),
    ]);
    expect(juntas.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    await t.responder('Gracias.').expect(200);
    await t.retirar('vive').expect(200);
    const u = await Terminado.crear(prueba, e);
    await u.opinar('vive').expect(200);
    await u.haceDias('vive', 14);
    expect(
      await app.get(AlertaSchedulerService).ejecutarTareasDiarias(),
    ).toContainEqual(
      expect.objectContaining({
        tarea: 'opiniones_por_salir',
        detalle: { publicadas: 1, errores: 0 },
      }),
    );
  });

  it('compartir el historial, verlo y quitarlo, de a uno y a la vez', async () => {
    const h = await ConHistoria.crear(prueba);
    const id = await h.arriendo();
    const respuestas = await Promise.all([
      h.compartir({ contratos: [id] }),
      h.compartir({ contratos: [id], dias: 15 }),
      h.c.e.get('/inquilino/historial', h.c.persona.token),
      h.vistaPrevia({ contratos: [id] }),
    ]);
    expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    await h.recibe().expect(200);
    await h.quitar().expect(200);
    await h.recibe().expect(404);
  });
});
