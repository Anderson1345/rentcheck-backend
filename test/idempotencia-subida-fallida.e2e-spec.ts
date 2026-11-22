import { archivoDePrueba } from './helpers/archivos.helper';
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  fechaHoyLocal,
  registrarArrendador,
  RespuestaCrearContrato,
  RespuestaCrearInmueble,
} from './helpers/crear-datos.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface ContratoPreparado {
  access_token: string;
  inmueble: RespuestaCrearInmueble;
  contrato: RespuestaCrearContrato;
  inquilinoToken: string;
}

const CLAVE = 'clave-subida-fallida-01';

describe('Liberación de clave de idempotencia tras fallo de subida (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let almacenamiento: AlmacenamientoService;

  beforeEach(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    await limpiarBd(prisma);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    almacenamiento = moduleFixture.get(AlmacenamientoService);
    await app.init();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
    await prisma.$disconnect();
  });

  afterAll(async () => {
    await prisma.$connect();
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  async function prepararContrato(sufijo: string): Promise<ContratoPreparado> {
    const { access_token } = await registrarArrendador(
      app,
      `Arrendador ${sufijo}`,
      `subida-fallida-${sufijo}@correo.com`,
    );
    const inmueble = await crearInmueble(app, access_token, `FAL-${sufijo}`);
    const inquilino = await crearInquilino(app, access_token);
    const contrato = await crearContrato(
      app,
      access_token,
      inmueble.unidades[0].id,
      inquilino.id,
      { fecha_inicio: fechaHoyLocal() },
    );
    const inquilinoToken = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      `inquilino-subida-${sufijo}@correo.com`,
    );
    return { access_token, inmueble, contrato, inquilinoToken };
  }

  function enviarPago(token: string, contratoId: string) {
    return request(app.getHttpServer())
      .post('/pagos')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', CLAVE)
      .field('contratoId', contratoId)
      .field('monto_centavos', '1000000')
      .field('fecha_reportada', fechaHoyLocal())
      .attach('comprobante', archivoDePrueba('png', 'mismo comprobante'), {
        filename: 'comprobante.png',
        contentType: 'image/png',
      });
  }

  function enviarSolicitud(token: string, unidadId: string) {
    return request(app.getHttpServer())
      .post('/solicitudes-mantenimiento')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', CLAVE)
      .field('unidadId', unidadId)
      .field('descripcion', 'El lavadero tiene una fuga de agua.')
      .field('urgencia', 'ALTO')
      .attach('adjunto', archivoDePrueba('png', 'mismo adjunto'), {
        filename: 'evidencia.png',
        contentType: 'image/png',
      });
  }

  it('pago: libera la clave si falla la subida y permite reintentar con la misma clave', async () => {
    const { contrato, inquilinoToken } = await prepararContrato('pago');
    const subir = jest
      .spyOn(almacenamiento, 'subirArchivo')
      .mockRejectedValueOnce(new Error('fallo simulado'))
      .mockResolvedValueOnce('pagos/reintento/comprobante.png');

    const fallida = await enviarPago(inquilinoToken, contrato.id);
    expect(fallida.status).not.toBe(HttpStatus.CREATED);
    expect(await prisma.claveIdempotencia.count()).toBe(0);
    expect(await prisma.pago.count()).toBe(0);

    await enviarPago(inquilinoToken, contrato.id).expect(HttpStatus.CREATED);
    expect(await prisma.pago.count()).toBe(1);
    const clave = await prisma.claveIdempotencia.findUniqueOrThrow({
      where: {
        inquilino_id_endpoint_clave: {
          inquilino_id: contrato.inquilino.id,
          endpoint: 'POST /pagos',
          clave: CLAVE,
        },
      },
    });
    expect(clave.recurso_id).not.toBeNull();
    expect(subir).toHaveBeenCalledTimes(2);
  });

  it('solicitud de mantenimiento: libera la clave si falla la subida y permite reintentar con la misma clave', async () => {
    const { inmueble, contrato, inquilinoToken } =
      await prepararContrato('solicitud');
    const subir = jest
      .spyOn(almacenamiento, 'subirArchivo')
      .mockRejectedValueOnce(new Error('fallo simulado'))
      .mockResolvedValueOnce(
        'solicitudes-mantenimiento/reintento/evidencia.png',
      );

    const fallida = await enviarSolicitud(
      inquilinoToken,
      inmueble.unidades[0].id,
    );
    expect(fallida.status).not.toBe(HttpStatus.CREATED);
    expect(await prisma.claveIdempotencia.count()).toBe(0);
    expect(await prisma.solicitudMantenimiento.count()).toBe(0);

    await enviarSolicitud(inquilinoToken, inmueble.unidades[0].id).expect(
      HttpStatus.CREATED,
    );
    expect(await prisma.solicitudMantenimiento.count()).toBe(1);
    const clave = await prisma.claveIdempotencia.findUniqueOrThrow({
      where: {
        inquilino_id_endpoint_clave: {
          inquilino_id: contrato.inquilino.id,
          endpoint: 'POST /solicitudes-mantenimiento',
          clave: CLAVE,
        },
      },
    });
    expect(clave.recurso_id).not.toBeNull();
    expect(subir).toHaveBeenCalledTimes(2);
  });
});
