import { HttpStatus, INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { registrarArrendador } from './helpers/crear-datos.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const OK: number = HttpStatus.OK;
const MALA_PETICION: number = HttpStatus.BAD_REQUEST;

interface Perfil {
  id: string;
  nombre: string;
  llave_breb: string | null;
  [clave: string]: unknown;
}

describe('Llave Bre-B del arrendador (e2e, P1-B1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let contador = 0;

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
    jest.restoreAllMocks();
    await app.close();
    await prisma.$disconnect();
  });

  afterAll(async () => {
    await prisma.$connect();
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  async function arrendador() {
    contador += 1;
    const { access_token } = await registrarArrendador(
      app,
      `Arrendador llave ${contador}`,
      `llave-${contador}@correo.com`,
    );
    return access_token;
  }

  const patch = (token: string, cuerpo: object) =>
    request(app.getHttpServer())
      .patch('/arrendadores/perfil')
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);

  const perfil = async (token: string) =>
    (
      await request(app.getHttpServer())
        .get('/arrendadores/perfil')
        .set('Authorization', `Bearer ${token}`)
        .expect(OK)
    ).body as Perfil;

  it('el perfil trae llave_breb en null mientras no se guarde ninguna', async () => {
    const token = await arrendador();
    const datos = await perfil(token);
    expect(datos).toHaveProperty('llave_breb', null);
  });

  it('guarda la llave recortada y el perfil la devuelve (PATCH y GET)', async () => {
    const token = await arrendador();
    const respuesta = await patch(token, {
      llave_breb: '  @camilo.pardo  ',
    }).expect(OK);
    expect((respuesta.body as Perfil).llave_breb).toBe('@camilo.pardo');
    expect((await perfil(token)).llave_breb).toBe('@camilo.pardo');
  });

  it.each([
    '3001234567',
    'camilo@correo.com',
    '@camilo',
    'abc',
    'A'.repeat(60),
  ])('acepta formatos de llave habituales: %s', async (llave) => {
    const token = await arrendador();
    await patch(token, { llave_breb: llave }).expect(OK);
    expect((await perfil(token)).llave_breb).toBe(llave);
  });

  it('actualizar otros campos no toca la llave guardada', async () => {
    const token = await arrendador();
    await patch(token, { llave_breb: '3001234567' }).expect(OK);
    await patch(token, { nombre: 'Otro Nombre' }).expect(OK);
    const datos = await perfil(token);
    expect(datos.nombre).toBe('Otro Nombre');
    expect(datos.llave_breb).toBe('3001234567');
  });

  it.each([
    ['null', null],
    ['texto vacío', ''],
    ['solo espacios', '   '],
  ])('la borra con %s', async (_nombre, valor) => {
    const token = await arrendador();
    await patch(token, { llave_breb: '3001234567' }).expect(OK);
    const respuesta = await patch(token, { llave_breb: valor }).expect(OK);
    expect((respuesta.body as Perfil).llave_breb).toBeNull();
    expect((await perfil(token)).llave_breb).toBeNull();
  });

  it.each([
    ['espacios internos', 'abc def'],
    ['tabulación interna', 'abc\tdef'],
    ['carácter de control', 'abc\u0007def'],
    ['byte nulo', 'abc\u0000def'],
    ['salto de línea interno', 'abc\ndef'],
    ['demasiado corta (2)', 'ab'],
    ['demasiado larga (61)', 'A'.repeat(61)],
    ['un número en vez de texto', 3001234567],
    ['un objeto', { llave: 'abc' }],
  ])('rechaza con 400 LLAVE_BREB_INVALIDA: %s', async (_nombre, valor) => {
    const token = await arrendador();
    await patch(token, { llave_breb: '3001234567' }).expect(OK);
    const respuesta = await patch(token, { llave_breb: valor }).expect(
      MALA_PETICION,
    );
    expect(respuesta.body).toMatchObject({
      statusCode: MALA_PETICION,
      codigo: 'LLAVE_BREB_INVALIDA',
    });
    // La respuesta de error no repite la llave enviada.
    expect(JSON.stringify(respuesta.body)).not.toContain('abc');
    // Una llave inválida no cambia la que ya estaba guardada.
    expect((await perfil(token)).llave_breb).toBe('3001234567');
  });

  it('una llave inválida junto a otros campos no guarda nada de esa petición', async () => {
    const token = await arrendador();
    const antes = await perfil(token);
    await patch(token, {
      nombre: 'No debe guardarse',
      llave_breb: 'a b',
    }).expect(MALA_PETICION);
    expect((await perfil(token)).nombre).toBe(antes.nombre);
  });

  it('otro arrendador no ve la llave: la suya sigue en null y guardar la suya no cambia la primera', async () => {
    const tokenA = await arrendador();
    const tokenB = await arrendador();
    await patch(tokenA, { llave_breb: 'llave-de-A' }).expect(OK);
    expect((await perfil(tokenB)).llave_breb).toBeNull();
    await patch(tokenB, { llave_breb: 'llave-de-B' }).expect(OK);
    expect((await perfil(tokenA)).llave_breb).toBe('llave-de-A');
    expect((await perfil(tokenB)).llave_breb).toBe('llave-de-B');
  });

  it('la llave no se escribe en los logs, ni al guardarla ni al rechazarla', async () => {
    const espias = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
      (nivel) =>
        jest.spyOn(Logger.prototype, nivel).mockImplementation(() => undefined),
    );
    const token = await arrendador();
    await patch(token, { llave_breb: 'SECRETA-12345' }).expect(OK);
    await patch(token, { llave_breb: 'SECRETA 12345' }).expect(MALA_PETICION);
    const todo = JSON.stringify(espias.flatMap((espia) => espia.mock.calls));
    expect(todo).not.toContain('SECRETA');
  });
});
