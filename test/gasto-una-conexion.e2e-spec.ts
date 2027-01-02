import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketEnMemoria } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

/** El servidor completo con UNA conexión: si algo espera al cliente de afuera dentro de una transacción, se traba. */
describe('Gastos con una sola conexión (BK4 J2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;

  beforeAll(async () => {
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

  it('anotar, corregir, anular y resumir, de a uno y a la vez', async () => {
    const e = await Escenario.crear(app);
    const { id, unidad } = await e.contrato();
    const { inmueble_id } = await prisma.unidad.findUniqueOrThrow({
      where: { id: unidad.id },
    });
    await e
      .post(`/contratos/${id}/arreglos`, {
        descripcion: 'Se cambió la chapa',
        costo_centavos: 5_000,
        resuelta_el: enDias(0),
      })
      .expect(201);
    const anotar = (valor: number) =>
      e
        .subir('/gastos')
        .set('Idempotency-Key', `una-conexion-${valor}`)
        .field('inmueble_id', inmueble_id)
        .field('unidad_id', unidad.id)
        .field('categoria', 'ARREGLO')
        .field('en_que', 'Chapa')
        .field('valor_centavos', String(valor))
        .field('dia', enDias(0))
        .attach('archivo', archivoDePrueba('pdf'), {
          filename: 'f.pdf',
          contentType: 'application/pdf',
        });
    await anotar(5_000).expect(409);
    const gasto = idDe(await anotar(6_000).expect(201));
    await e.patch(`/gastos/${gasto}`, { valor_centavos: 5_000 }).expect(409);
    const respuestas = await Promise.all([
      anotar(7_000),
      anotar(8_000),
      e.patch(`/gastos/${gasto}`, { valor_centavos: 6_500 }),
      e.get('/gastos/resumen'),
      e.get('/gastos/resumen/csv'),
      e.get('/gastos'),
    ]);
    expect(respuestas.map((r) => r.status)).toEqual([
      201, 201, 200, 200, 200, 200,
    ]);
    await e.post(`/gastos/${gasto}/anular`, { motivo: 'No era' }).expect(200);
    expect((await e.get('/gastos/resumen').expect(200)).body).toMatchObject({
      gastado_centavos: 20_000,
    });
  });
});
