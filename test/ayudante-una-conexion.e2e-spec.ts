import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { Ayudante, montar } from './ayudante.datos';
import { PUEDE } from './ayudante-rutas.datos';
import { BucketEnMemoria } from './helpers/app-de-prueba';
import { limpiarBd } from './helpers/limpiar-bd';

/** El servidor completo con UNA conexión: si algo espera al cliente de afuera dentro de una transacción, se traba. */
describe('Quien ayuda, con una sola conexión (BK4 J3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const bucket = new BucketEnMemoria();

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL ?? '',
        max: 1,
      }),
    });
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
  });
  afterAll(async () => {
    try {
      await limpiarBd(prisma);
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  it('todas las rutas que puede, de a una, y varias a la vez con quitarle el acceso', async () => {
    const { dueno, viejo, rutas } = await montar({
      app,
      prisma: prisma as PrismaService,
      bucket,
      cerrar: () => Promise.resolve(),
    });
    const paola = await Ayudante.crear(app, dueno);
    for (const ruta of Object.values(PUEDE).flat()) {
      expect([ruta, (await rutas[ruta](paola)).status < 300]).toEqual([
        ruta,
        true,
      ]);
    }
    const arreglo = () =>
      paola.post(`/contratos/${viejo.id}/arreglos`, { descripcion: 'Otro' });
    const varias = await Promise.all([
      arreglo(),
      arreglo(),
      dueno.reportar(viejo),
      paola.get('/pagos'),
      dueno.post(`/ayudantes/${paola.acceso}/quitar`),
      arreglo(),
    ]);
    for (const r of varias) expect([200, 201, 204, 404]).toContain(r.status);
    await arreglo().expect(404);
  }, 60_000);
});
