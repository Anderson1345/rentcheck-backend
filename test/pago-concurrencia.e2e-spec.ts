import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { EstadoPago } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { archivoDePrueba } from './helpers/archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  PagoCreado,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias, fechaISO, hoyDePrueba } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const REPETICIONES = 20;
const CANON = 1_000_000;

describe('Reporte concurrente de pagos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let arrendadorToken: string;
  let inquilinoToken: string;
  let contratoId: string;

  function mesPasado(meses: number): Date {
    const hoy = hoyDePrueba();
    return new Date(
      Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - meses, 1),
    );
  }

  beforeAll(async () => {
    // Se ejercitan HTTP, Prisma y la emisión del recibo sin latencia del bucket.
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AlmacenamientoService)
      .useValue({
        subirArchivo: (_buffer: Buffer, ruta: string) => Promise.resolve(ruta),
        eliminarArchivo: () => Promise.resolve(),
        generarUrlFirmada: () => Promise.resolve('https://pruebas.invalid/pdf'),
      })
      .compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await limpiarBd(prisma);

    const arrendador = await registrarArrendador(
      app,
      'Arrendador Concurrencia',
      'concurrencia-pagos@correo.com',
    );
    arrendadorToken = arrendador.access_token;
    const inmueble = await crearInmueble(app, arrendadorToken);
    const inquilino = await crearInquilino(app, arrendadorToken);
    const contrato = await crearContrato(
      app,
      arrendadorToken,
      inmueble.unidades[0].id,
      inquilino.id,
      {
        fecha_inicio: fechaISO(mesPasado(2 * REPETICIONES + 1)),
        canon_centavos: CANON,
      },
    );
    contratoId = contrato.id;
    inquilinoToken = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      'inquilino-concurrencia@correo.com',
    );
  });

  afterAll(async () => {
    try {
      if (prisma) await limpiarBd(prisma);
    } finally {
      if (app) await app.close();
    }
  });

  function reportar(periodo: Date, clave: string, monto = CANON) {
    return request(app.getHttpServer())
      .post('/pagos')
      .set('Authorization', `Bearer ${inquilinoToken}`)
      .set('Idempotency-Key', clave)
      .field('contratoId', contratoId)
      .field('fecha_reportada', enDias(0))
      .field('periodo', fechaISO(periodo))
      .field('monto_centavos', String(monto))
      .attach('comprobante', archivoDePrueba('png', 'concurrencia'), {
        filename: 'comprobante.png',
        contentType: 'image/png',
      });
  }

  function pagosDelPeriodo(periodo: Date) {
    return prisma.pago.findMany({
      where: { contrato_id: contratoId, periodo },
      select: { id: true, estado: true, comprobante_ruta: true },
    });
  }

  it('aprobar y reportar en paralelo preservan recibos y pendientes (20 repeticiones)', async () => {
    for (let vuelta = 1; vuelta <= REPETICIONES; vuelta++) {
      const periodo = mesPasado(vuelta);
      const inicial = await reportar(periodo, `inicial-${vuelta}`).expect(
        HttpStatus.CREATED,
      );
      const { id } = inicial.body as PagoCreado;

      const [aprobacion, reporte] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/pagos/${id}/aprobar`)
          .set('Authorization', `Bearer ${arrendadorToken}`),
        reportar(periodo, `reporte-${vuelta}`),
      ]);

      const pagos = await pagosDelPeriodo(periodo);
      const pendientes = pagos.filter((p) => p.estado === EstadoPago.PENDIENTE);
      const original = pagos.find((p) => p.id === id);
      const recibo = await prisma.documentoEmitido.findUnique({
        where: { pago_id: id },
      });

      if (aprobacion.status === Number(HttpStatus.OK)) {
        expect(reporte.status).toBe(HttpStatus.CONFLICT);
        expect(reporte.body).toMatchObject({ codigo: 'PERIODO_YA_PAGADO' });
        expect(original?.estado).toBe(EstadoPago.APROBADO);
        expect(recibo).not.toBeNull();
        expect(pendientes).toHaveLength(0);
      } else {
        expect(aprobacion.status).toBe(HttpStatus.CONFLICT);
        expect(aprobacion.body).toMatchObject({ codigo: 'PAGO_YA_PROCESADO' });
        expect(reporte.status).toBe(HttpStatus.CREATED);
        expect(original?.estado).toBe(EstadoPago.REEMPLAZADO);
        expect(recibo).toBeNull();
        expect(pendientes.map((p) => p.id)).toEqual([
          (reporte.body as PagoCreado).id,
        ]);
      }
    }
  }, 120_000);

  it('dos claves distintas dejan exactamente un pendiente (20 repeticiones)', async () => {
    for (let vuelta = 1; vuelta <= REPETICIONES; vuelta++) {
      const periodo = mesPasado(REPETICIONES + vuelta);
      await Promise.all([
        reportar(periodo, `primero-${vuelta}`).expect(HttpStatus.CREATED),
        reportar(periodo, `segundo-${vuelta}`).expect(HttpStatus.CREATED),
      ]);

      const pagos = await pagosDelPeriodo(periodo);
      expect(pagos.map((p) => p.estado).sort()).toEqual([
        EstadoPago.PENDIENTE,
        EstadoPago.REEMPLAZADO,
      ]);
      expect(new Set(pagos.map((p) => p.comprobante_ruta)).size).toBe(2);
    }
  }, 120_000);

  it('rechaza 2147483648 centavos con 400 antes de guardar el pago', async () => {
    const periodo = mesPasado(2 * REPETICIONES + 1);
    const respuesta = await reportar(
      periodo,
      'monto-excesivo',
      2_147_483_648,
    ).expect(HttpStatus.BAD_REQUEST);

    const { codigo, detalles } = respuesta.body as {
      codigo: string;
      detalles: string[];
    };
    expect(codigo).toBe('VALIDACION');
    expect(detalles).toContain(
      'El monto no puede superar 2147483647 centavos.',
    );
    expect(await pagosDelPeriodo(periodo)).toHaveLength(0);
  });
});
