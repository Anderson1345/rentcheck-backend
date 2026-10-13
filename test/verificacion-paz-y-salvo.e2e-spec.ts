// N1-B2: página pública de verificación del paz y salvo (sin autenticación): "Auténtico" o "Anulado", número,
// fecha de corte y huella; nada personal. Un código de recibo en esta ruta (y al revés) es 404.
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EstadoPago } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

jest.setTimeout(120_000);

interface Documento {
  id: string;
  hash_sha256: string;
  url_verificacion: string;
  codigo_verificacion: string;
}

const NOMBRE_ARRENDADOR = 'Arrendadora Reservadísima';
const NOMBRE_INQUILINO = 'Nombre Secreto Inquilino';
const CEDULA_INQUILINO = '7770001234';
const TELEFONO_INQUILINO = '3151112233';
const DIRECCION = 'Calle 123 # 45-67';
const NO_ENCONTRADO: number = HttpStatus.NOT_FOUND;
const CODIGO_INEXISTENTE = 'ABCDEFGHJKLMNPQRSTUV';

describe('Verificación pública del paz y salvo (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeEach(async () => {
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
    await app.close();
    await prisma.$disconnect();
  });

  afterAll(async () => {
    await prisma.$connect();
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  /** Un paz y salvo y un recibo emitidos, con datos personales reconocibles en el contrato. */
  async function prepararDocumentos() {
    const { access_token, arrendador } = await registrarArrendador(
      app,
      NOMBRE_ARRENDADOR,
      'verificacion-ps@correo.com',
    );
    const inmueble = await crearInmueble(app, access_token, 'VPS-1');
    const inquilino = await crearInquilino(app, access_token);
    const contrato = await crearContrato(
      app,
      access_token,
      inmueble.unidades[0].id,
      inquilino.id,
      { fecha_inicio: enDias(0), fecha_fin: enDias(365) },
    );
    await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      'inquilino-verificacion-ps@correo.com',
    );
    await prisma.contrato.update({
      where: { id: contrato.id },
      data: {
        inquilino_nombre: NOMBRE_INQUILINO,
        inquilino_cedula: CEDULA_INQUILINO,
        inquilino_telefono: TELEFONO_INQUILINO,
      },
    });
    const pazYSalvo = (
      await request(app.getHttpServer())
        .post(`/contratos/${contrato.id}/paz-y-salvo`)
        .set('Authorization', `Bearer ${access_token}`)
        .expect(HttpStatus.CREATED)
    ).body as Documento;

    const pago = await prisma.pago.create({
      data: {
        arrendador_id: arrendador.id,
        contrato_id: contrato.id,
        monto_centavos: 123_456_700,
        fecha_reportada: hoyEnBogota(),
        periodo: hoyEnBogota(),
        estado: EstadoPago.APROBADO,
      },
    });
    const recibo = (
      await request(app.getHttpServer())
        .get(`/pagos/${pago.id}/recibo`)
        .set('Authorization', `Bearer ${access_token}`)
        .expect(HttpStatus.OK)
    ).body as { url_verificacion: string };
    return {
      token: access_token,
      arrendadorId: arrendador.id,
      contratoId: contrato.id,
      pagoId: pago.id,
      pazYSalvo,
      codigoPazYSalvo: pazYSalvo.codigo_verificacion,
      codigoRecibo: recibo.url_verificacion.split('/').pop() ?? '',
    };
  }

  const verificarPazYSalvo = (codigo: string) =>
    request(app.getHttpServer()).get(`/verificar/paz-y-salvo/${codigo}`);
  const verificarRecibo = (codigo: string) =>
    request(app.getHttpServer()).get(`/verificar/recibo/${codigo}`);

  it('un código válido responde 200 HTML con Auténtico, número, fecha de corte y huella', async () => {
    const d = await prepararDocumentos();
    const respuesta = await verificarPazYSalvo(d.codigoPazYSalvo).expect(
      HttpStatus.OK,
    );
    expect(respuesta.headers['content-type']).toMatch(/^text\/html/);
    const html = respuesta.text;
    expect(html).toContain('Auténtico');
    expect(html).toContain('PS-000001');
    expect(html).toContain(d.pazYSalvo.hash_sha256);
    const hoy = hoyEnBogota();
    const meses = [
      'enero',
      'febrero',
      'marzo',
      'abril',
      'mayo',
      'junio',
      'julio',
      'agosto',
      'septiembre',
      'octubre',
      'noviembre',
      'diciembre',
    ];
    expect(html).toContain(
      `${hoy.getUTCDate()} de ${meses[hoy.getUTCMonth()]} de ${hoy.getUTCFullYear()}`,
    );
  });

  it('no revela nombres, cédula, teléfono, dirección, montos, ids ni rutas', async () => {
    const d = await prepararDocumentos();
    const html = (await verificarPazYSalvo(d.codigoPazYSalvo).expect(200)).text;
    for (const prohibido of [
      NOMBRE_ARRENDADOR,
      'Reservadísima',
      NOMBRE_INQUILINO,
      CEDULA_INQUILINO,
      TELEFONO_INQUILINO,
      DIRECCION,
      'Bogota',
      'verificacion-ps@correo.com',
      'inquilino-verificacion-ps@correo.com',
      d.arrendadorId,
      d.contratoId,
      d.pazYSalvo.id,
      'paz-y-salvo/',
      'REF-',
      '$',
    ]) {
      expect(html).not.toContain(prohibido);
    }
  });

  it('el código en minúsculas también verifica (se normaliza)', async () => {
    const d = await prepararDocumentos();
    const r = await verificarPazYSalvo(d.codigoPazYSalvo.toLowerCase()).expect(
      HttpStatus.OK,
    );
    expect(r.text).toContain('Auténtico');
  });

  it('un código inexistente y uno de formato inválido dan EXACTAMENTE la misma respuesta 404', async () => {
    await prepararDocumentos();
    const inexistente = await verificarPazYSalvo(CODIGO_INEXISTENTE).expect(
      HttpStatus.NOT_FOUND,
    );
    for (const codigo of [
      'corto',
      'A'.repeat(200),
      '0'.repeat(20),
      '%3Cscript%3Ealert(1)%3C%2Fscript%3E',
    ]) {
      const r = await verificarPazYSalvo(codigo).expect(HttpStatus.NOT_FOUND);
      expect(r.text).toBe(inexistente.text);
      expect(r.headers['content-type']).toBe(
        inexistente.headers['content-type'],
      );
    }
    expect(inexistente.text).toContain('No encontrado');
    expect(inexistente.text).not.toContain('script');
    expect(inexistente.text).not.toContain(CODIGO_INEXISTENTE);
  });

  it('el código de un recibo en la ruta de paz y salvo (y al revés) responde 404', async () => {
    const d = await prepararDocumentos();
    const inexistente = await verificarPazYSalvo(CODIGO_INEXISTENTE).expect(
      HttpStatus.NOT_FOUND,
    );
    const reciboEnPazYSalvo = await verificarPazYSalvo(d.codigoRecibo).expect(
      HttpStatus.NOT_FOUND,
    );
    expect(reciboEnPazYSalvo.text).toBe(inexistente.text);
    const inexistenteRecibo = await verificarRecibo(CODIGO_INEXISTENTE).expect(
      HttpStatus.NOT_FOUND,
    );
    const pazYSalvoEnRecibo = await verificarRecibo(d.codigoPazYSalvo).expect(
      HttpStatus.NOT_FOUND,
    );
    expect(pazYSalvoEnRecibo.text).toBe(inexistenteRecibo.text);
  });

  it('la ruta del recibo sigue funcionando igual con su propio código', async () => {
    const d = await prepararDocumentos();
    const r = await verificarRecibo(d.codigoRecibo).expect(HttpStatus.OK);
    expect(r.text).toContain('Recibo auténtico');
    expect(r.text).toContain('R-000001');
  });

  it('un paz y salvo con anulado_en puesto dice Anulado', async () => {
    const d = await prepararDocumentos();
    await prisma.documentoEmitido.update({
      where: { id: d.pazYSalvo.id },
      data: { anulado_en: new Date() },
    });
    const r = await verificarPazYSalvo(d.codigoPazYSalvo).expect(HttpStatus.OK);
    expect(r.text).toContain('Anulado');
    expect(r.text).not.toContain('Paz y salvo auténtico');
  });

  it('trae las cabeceras de seguridad y no se guarda en caché', async () => {
    const d = await prepararDocumentos();
    for (const respuesta of [
      await verificarPazYSalvo(d.codigoPazYSalvo).expect(HttpStatus.OK),
      await verificarPazYSalvo(CODIGO_INEXISTENTE).expect(HttpStatus.NOT_FOUND),
    ]) {
      expect(respuesta.headers['cache-control']).toBe('no-store');
      expect(respuesta.headers['x-robots-tag']).toMatch(/noindex/);
      expect(respuesta.headers['referrer-policy']).toBe('no-referrer');
      expect(respuesta.headers['x-content-type-options']).toBe('nosniff');
      const csp = respuesta.headers['content-security-policy'];
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain('script-src');
    }
  });

  it('no pide autenticación: con o sin token la respuesta es la misma', async () => {
    const d = await prepararDocumentos();
    const sinToken = await verificarPazYSalvo(d.codigoPazYSalvo).expect(200);
    const conToken = await verificarPazYSalvo(d.codigoPazYSalvo)
      .set('Authorization', `Bearer ${d.token}`)
      .expect(200);
    expect(conToken.text).toBe(sinToken.text);
  });

  it('se limita a 20 por minuto: la petición 21 responde 429', async () => {
    const estados: number[] = [];
    let ultima: request.Response | undefined;
    for (let i = 0; i < 21; i += 1) {
      ultima = await verificarPazYSalvo(CODIGO_INEXISTENTE);
      estados.push(ultima.status);
    }
    expect(estados.slice(0, 20).every((s) => s === NO_ENCONTRADO)).toBe(true);
    expect(ultima?.status).toBe(HttpStatus.TOO_MANY_REQUESTS);
  });
});
