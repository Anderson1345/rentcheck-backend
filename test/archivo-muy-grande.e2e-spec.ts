// B-70: toda subida que supera su límite responde 413 en español, con el código de siempre y el límite de esa ruta.
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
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
import { limpiarBd } from './helpers/limpiar-bd';

const MB = 1024 * 1024;
const id = randomUUID();

describe('Archivo muy grande (e2e, B-70)', () => {
  let app: INestApplication<App>;
  const tokens = { ARRENDADOR: '', INQUILINO: '' };

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    await limpiarBd(app.get(PrismaService, { strict: false }));
    const sufijo = randomUUID().slice(0, 8);
    const { access_token } = await registrarArrendador(
      app,
      'Arrendador',
      `grande-${sufijo}@correo.com`,
    );
    const inmueble = await crearInmueble(app, access_token, sufijo);
    const ficha = await crearInquilino(app, access_token);
    const contrato = await crearContrato(
      app,
      access_token,
      inmueble.unidades[0].id,
      ficha.id,
    );
    tokens.ARRENDADOR = access_token;
    tokens.INQUILINO = await autenticarInquilino(
      app,
      contrato.codigo_acceso!.codigo,
      `grande-i-${sufijo}@correo.com`,
    );
  });

  afterAll(async () => {
    await limpiarBd(app.get(PrismaService, { strict: false }));
    await app.close();
  });

  it.each<[string, string, keyof typeof tokens, number]>([
    [`/contratos/${id}/fotos-inventario`, 'foto', 'ARRENDADOR', 10],
    [`/inmuebles/${id}/documentos`, 'archivo', 'ARRENDADOR', 10],
    [`/inmuebles/${id}/foto-portada`, 'foto', 'ARRENDADOR', 10],
    [
      `/inmuebles/${id}/unidades/${id}/foto-principal`,
      'foto',
      'ARRENDADOR',
      10,
    ],
    ['/arrendadores/perfil/foto-cedula', 'foto', 'ARRENDADOR', 10],
    ['/inquilino/perfil/foto-cedula', 'foto', 'INQUILINO', 10],
    ['/pagos/leer-comprobante', 'comprobante', 'INQUILINO', 6],
    ['/pagos', 'comprobante', 'INQUILINO', 10],
    ['/solicitudes-mantenimiento', 'adjunto', 'INQUILINO', 20],
  ])('POST %s', async (ruta, campo, rol, limite) => {
    const r = await request(app.getHttpServer())
      .post(ruta)
      .set('Authorization', `Bearer ${tokens[rol]}`)
      .attach(campo, Buffer.alloc(limite * MB + 1), {
        filename: 'grande.jpg',
        contentType: 'image/jpeg',
      })
      .expect(HttpStatus.PAYLOAD_TOO_LARGE);
    const mensaje = `El archivo es muy grande. El tamaño máximo es ${limite} MB.`;
    expect(r.body).toEqual({
      statusCode: 413,
      codigo: 'CARGA_DEMASIADO_GRANDE',
      mensaje,
      message: mensaje,
    });
  });
});
