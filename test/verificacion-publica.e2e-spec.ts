// N1-B1: página pública de verificación de recibos (sin autenticación). Dice si un recibo es auténtico sin
// revelar datos personales; un código inválido o inexistente da siempre la misma respuesta.
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EstadoPago } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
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

interface ReciboRespuesta {
  numero: number;
  hash_sha256: string;
  url_verificacion: string;
}

const NOMBRE_ARRENDADOR = 'Arrendadora Reservadísima';
const NOMBRE_INQUILINO = 'Nombre Secreto Inquilino';
const CEDULA_INQUILINO = '7770001234';
const TELEFONO_INQUILINO = '3151112233';
const DIRECCION = 'Calle 123 # 45-67';
const NO_ENCONTRADO: number = HttpStatus.NOT_FOUND;
const CODIGO_INEXISTENTE = 'ABCDEFGHJKLMNPQRSTUV';

describe('Verificación pública de recibos (e2e)', () => {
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

  /** Un recibo emitido de un pago aprobado, con datos personales reconocibles en el contrato. */
  async function prepararRecibo() {
    const { access_token, arrendador } = await registrarArrendador(
      app,
      NOMBRE_ARRENDADOR,
      'verificacion@correo.com',
    );
    const inmueble = await crearInmueble(app, access_token, 'VER-1');
    const inquilino = await crearInquilino(app, access_token);
    const contrato = await crearContrato(
      app,
      access_token,
      inmueble.unidades[0].id,
      inquilino.id,
      { fecha_inicio: enDias(-100), fecha_fin: enDias(265) },
    );
    await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      'inquilino-verificacion@correo.com',
    );
    await prisma.contrato.update({
      where: { id: contrato.id },
      data: {
        inquilino_nombre: NOMBRE_INQUILINO,
        inquilino_cedula: CEDULA_INQUILINO,
        inquilino_telefono: TELEFONO_INQUILINO,
      },
    });
    const pago = await prisma.pago.create({
      data: {
        arrendador_id: arrendador.id,
        contrato_id: contrato.id,
        monto_centavos: 123_456_700,
        fecha_reportada: new Date(Date.UTC(2026, 2, 9)),
        periodo: new Date(Date.UTC(2026, 2, 1)),
        estado: EstadoPago.APROBADO,
        comprobante_ruta: 'comprobantes/secreto.png',
      },
    });
    const recibo = (
      await request(app.getHttpServer())
        .get(`/pagos/${pago.id}/recibo`)
        .set('Authorization', `Bearer ${access_token}`)
        .expect(HttpStatus.OK)
    ).body as ReciboRespuesta;
    const codigo = recibo.url_verificacion.split('/').pop() ?? '';
    return {
      token: access_token,
      arrendadorId: arrendador.id,
      contratoId: contrato.id,
      pagoId: pago.id,
      recibo,
      codigo,
    };
  }

  const verificar = (codigo: string) =>
    request(app.getHttpServer()).get(`/verificar/recibo/${codigo}`);

  it('un código válido responde 200 HTML con Auténtico, número, fecha del pago, monto, período y huella', async () => {
    const r = await prepararRecibo();
    const respuesta = await verificar(r.codigo).expect(HttpStatus.OK);
    expect(respuesta.headers['content-type']).toMatch(/^text\/html/);
    const html = respuesta.text;
    expect(html).toContain('Auténtico');
    expect(html).toContain('R-000001');
    expect(html).toContain('$1.234.567');
    expect(html).toContain('marzo de 2026'); // período
    expect(html).toContain('9 de marzo de 2026'); // fecha del pago
    expect(html).toContain(r.recibo.hash_sha256);
  });

  it('no revela nombres, cédula, teléfono, dirección, ids ni rutas', async () => {
    const r = await prepararRecibo();
    const html = (await verificar(r.codigo).expect(HttpStatus.OK)).text;
    for (const prohibido of [
      NOMBRE_ARRENDADOR,
      'Reservadísima',
      NOMBRE_INQUILINO,
      CEDULA_INQUILINO,
      TELEFONO_INQUILINO,
      DIRECCION,
      'Bogota',
      'verificacion@correo.com',
      'inquilino-verificacion@correo.com',
      r.arrendadorId,
      r.contratoId,
      r.pagoId,
      'comprobantes/',
      'recibos/',
      'REF-',
    ]) {
      expect(html).not.toContain(prohibido);
    }
  });

  it('el código en minúsculas también verifica (se normaliza)', async () => {
    const r = await prepararRecibo();
    const respuesta = await verificar(r.codigo.toLowerCase()).expect(
      HttpStatus.OK,
    );
    expect(respuesta.text).toContain('Auténtico');
  });

  it('un código inexistente y uno de formato inválido dan EXACTAMENTE la misma respuesta 404', async () => {
    await prepararRecibo();
    const inexistente = await verificar(CODIGO_INEXISTENTE).expect(
      HttpStatus.NOT_FOUND,
    );
    const respuestas = [
      inexistente,
      await verificar('corto').expect(HttpStatus.NOT_FOUND),
      await verificar('A'.repeat(200)).expect(HttpStatus.NOT_FOUND),
      await verificar('0'.repeat(20)).expect(HttpStatus.NOT_FOUND),
      await verificar('%3Cscript%3Ealert(1)%3C%2Fscript%3E').expect(
        HttpStatus.NOT_FOUND,
      ),
    ];
    for (const r of respuestas) {
      expect(r.text).toBe(inexistente.text);
      expect(r.headers['content-type']).toBe(
        inexistente.headers['content-type'],
      );
    }
    expect(inexistente.text).toContain('No encontrado');
    // La entrada nunca se refleja en la página.
    expect(inexistente.text).not.toContain('script');
    expect(inexistente.text).not.toContain(CODIGO_INEXISTENTE);
  });

  it('un recibo con anulado_en puesto dice Anulado', async () => {
    const r = await prepararRecibo();
    await prisma.documentoEmitido.updateMany({
      where: { arrendador_id: r.arrendadorId },
      data: { anulado_en: new Date() },
    });
    const respuesta = await verificar(r.codigo).expect(HttpStatus.OK);
    expect(respuesta.text).toContain('Anulado');
    expect(respuesta.text).not.toContain('Recibo auténtico');
  });

  it('trae las cabeceras de seguridad y no se guarda en caché', async () => {
    const r = await prepararRecibo();
    for (const respuesta of [
      await verificar(r.codigo).expect(HttpStatus.OK),
      await verificar(CODIGO_INEXISTENTE).expect(HttpStatus.NOT_FOUND),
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

  it('no pide autenticación: ni con token ni sin él cambia la respuesta', async () => {
    const r = await prepararRecibo();
    const sinToken = await verificar(r.codigo).expect(HttpStatus.OK);
    const conToken = await verificar(r.codigo)
      .set('Authorization', `Bearer ${r.token}`)
      .expect(HttpStatus.OK);
    expect(conToken.text).toBe(sinToken.text);
  });

  it('se limita a 20 por minuto: la petición 21 responde 429', async () => {
    let ultima: request.Response | undefined;
    const estados: number[] = [];
    for (let i = 0; i < 21; i += 1) {
      ultima = await verificar(CODIGO_INEXISTENTE);
      estados.push(ultima.status);
    }
    expect(estados.slice(0, 20).every((s) => s === NO_ENCONTRADO)).toBe(true);
    expect(ultima?.status).toBe(HttpStatus.TOO_MANY_REQUESTS);
  });
});
