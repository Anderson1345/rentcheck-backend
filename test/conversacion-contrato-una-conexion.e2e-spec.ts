import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import type { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { Conversando } from './conversacion.datos';
import { anuncioPublicado } from './helpers/anuncio.helper';
import { type AppDePrueba, BucketEnMemoria } from './helpers/app-de-prueba';
import { contratoValido } from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

/** Como `una-conexion`: si una transacción usa el cliente de afuera, o espera algo que nadie le puede dar, se traba. */
describe('Del anuncio al contrato con una sola conexión a la base (BK3 H7)', () => {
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

  it('llenar, crear unido, ver y aceptar, y registrar uno que ya existía, varios a la vez', async () => {
    const e = await Escenario.crear(app);
    const prueba = { app, prisma } as unknown as AppDePrueba;
    const c = await Conversando.crear(prueba, e);
    const otro = await anuncioPublicado(e);
    await e.get(c.ruta('arrienda', '/contrato-lleno')).expect(200);
    const cedula = '71234567';
    const [creado, ...mas] = await Promise.all([
      e.post(
        '/contratos',
        contratoValido(c.anuncio.unidadId, '', {
          inquilino_id: undefined,
          inquilino_nuevo: {
            nombre: 'Hermenegildo Tibaduiza',
            cedula,
            telefono: '3167778899',
          },
          conversacion_id: c.id,
        }),
      ),
      e.existente({ lugar_nuevo: undefined, unidad_id: otro.unidadId }),
      c.escribir('busca', 'Quedo pendiente'),
    ]);
    expect([creado.status, ...mas.map(({ status }) => status)]).toEqual([
      201, 201, 201,
    ]);
    const estados = await Promise.all([
      e
        .get(c.ruta('busca', '/contrato'), c.persona.token)
        .then((r) => r.status),
      c
        .post('busca', '/aceptar-contrato', { cedula, entiendo: true })
        .then((r) => r.status),
      e.get('/conversaciones').then((r) => r.status),
    ]);
    expect(estados).toEqual([200, 200, 200]);
    expect(await c.ver('busca')).toMatchObject({
      contrato: { id: idDe(creado), estado: 'ACTIVO' },
    });
    expect(await prisma.anuncio.count({ where: { cerrado_en: null } })).toBe(0);
  });
});
