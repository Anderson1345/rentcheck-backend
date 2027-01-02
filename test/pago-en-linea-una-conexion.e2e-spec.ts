import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PagosEnLineaService } from '../src/pagos-en-linea/pagos-en-linea.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketEnMemoria } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { primerDiaDelMes } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import {
  avisar,
  avisoDe,
  configurar,
  encender,
  Pagina,
  QuienPaga,
  WompiFalso,
} from './pago-en-linea.datos';

/** El servidor completo con UNA conexión: si algo espera al cliente de afuera dentro de una transacción, se traba. */
describe.each(['de_mentira', 'wompi_pruebas'] as const)(
  'Pago en línea con una sola conexión: %s (BK4 J6)',
  (modo) => {
    let app: INestApplication<App>;
    let prisma: PrismaClient;
    let wompi: WompiFalso;

    beforeAll(async () => {
      wompi = new WompiFalso();
      configurar(modo);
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
        wompi.quitar();
        configurar();
      }
    });

    it('empezar, pagar, consultar, devolver y revisar, de a uno y a la vez', async () => {
      const e = await Escenario.crear(app);
      await encender(e);
      const v = await e.existenteVinculado({
        cuentas_desde: primerDiaDelMes(-3),
      });
      const quien = new QuienPaga(e, v);
      const p = await quien.empezar();
      const t =
        modo === 'wompi_pruebas' ? wompi.pagar(p.direccion_para_pagar!) : null;
      const pagar = () =>
        t
          ? avisar(app, avisoDe(t))
          : new Pagina(app, p.direccion_para_pagar!).enviar();
      await Promise.all([
        pagar(),
        pagar(),
        quien.ver(p.id),
        quien.pedir({ periodo: primerDiaDelMes(-2) }),
        e.reportar(v, { periodo: primerDiaDelMes(-1) }),
        app.get(PagosEnLineaService).revisar(),
      ]);
      expect((await quien.ver(p.id)).estado).toBe('APROBADO');
      expect(
        await prisma.pago.count({
          where: { contrato_id: v.id, medio: 'EN_LINEA' },
        }),
      ).toBe(1);
      if (t) {
        await avisar(app, avisoDe(wompi.cambiar(t, 'VOIDED')));
        expect((await quien.ver(p.id)).devuelto_en).not.toBeNull();
      }
    });
  },
);
