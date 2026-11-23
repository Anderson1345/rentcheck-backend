import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { anioActualEnBogota } from '../src/inmueble/avaluo.util';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { registrarArrendador } from './helpers/crear-datos.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface InmuebleRespuesta {
  id: string;
  barrio: string | null;
  avaluo_catastral_centavos: number | null;
  avaluo_anio: number | null;
  valor_comercial_centavos: number | null;
  unidades: Array<{ id: string }>;
}

const AVALUO_400_MILLONES = 40_000_000_000; // $400.000.000: no cabe en un Int de 32 bits

describe('Inmueble: avalúo, valor comercial y barrio (e2e, RP06-A)', () => {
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
    await app.close();
    await prisma.$disconnect();
  });

  afterAll(async () => {
    await prisma.$connect();
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  async function token(): Promise<string> {
    contador += 1;
    const { access_token } = await registrarArrendador(
      app,
      `Arrendador ${contador}`,
      `avaluo-${contador}@correo.com`,
    );
    return access_token;
  }

  const cuerpoBase = (extra: Record<string, unknown> = {}) => ({
    direccion: 'Calle 123 # 45-67',
    ciudad: 'Bogota',
    estrato: 3,
    matricula_inmobiliaria: `AVA-${contador}`,
    ...extra,
  });

  function crear(t: string, extra: Record<string, unknown> = {}) {
    return request(app.getHttpServer())
      .post('/inmuebles')
      .set('Authorization', `Bearer ${t}`)
      .send(cuerpoBase(extra));
  }

  function actualizar(t: string, id: string, cuerpo: Record<string, unknown>) {
    return request(app.getHttpServer())
      .patch(`/inmuebles/${id}`)
      .set('Authorization', `Bearer ${t}`)
      .send(cuerpo);
  }

  it('crea con los cuatro campos y los devuelve como number (nada de BigInt en el JSON)', async () => {
    const t = await token();
    const anio = anioActualEnBogota() - 1;
    const r = await crear(t, {
      avaluo_catastral_centavos: AVALUO_400_MILLONES,
      avaluo_anio: anio,
      valor_comercial_centavos: 50_000_000_000,
      barrio: '  Chapinero ',
    }).expect(HttpStatus.CREATED);
    const cuerpo = r.body as InmuebleRespuesta;
    expect(cuerpo.avaluo_catastral_centavos).toBe(AVALUO_400_MILLONES);
    expect(typeof cuerpo.avaluo_catastral_centavos).toBe('number');
    expect(cuerpo.valor_comercial_centavos).toBe(50_000_000_000);
    expect(cuerpo.avaluo_anio).toBe(anio);
    expect(cuerpo.barrio).toBe('Chapinero');

    // Se guardó como BIGINT en la base.
    const fila = await prisma.inmueble.findUniqueOrThrow({
      where: { id: cuerpo.id },
    });
    expect(fila.avaluo_catastral_centavos).toBe(BigInt(AVALUO_400_MILLONES));
  });

  it('un inmueble sin esos datos devuelve null en los cuatro campos (como los de hoy)', async () => {
    const t = await token();
    const r = await crear(t).expect(HttpStatus.CREATED);
    const c = r.body as InmuebleRespuesta;
    expect(c.avaluo_catastral_centavos).toBeNull();
    expect(c.avaluo_anio).toBeNull();
    expect(c.valor_comercial_centavos).toBeNull();
    expect(c.barrio).toBeNull();
  });

  it('GET /inmuebles y GET /inmuebles/:id devuelven los montos como number', async () => {
    const t = await token();
    const creado = (
      await crear(t, { avaluo_catastral_centavos: AVALUO_400_MILLONES }).expect(
        HttpStatus.CREATED,
      )
    ).body as InmuebleRespuesta;

    const detalle = await request(app.getHttpServer())
      .get(`/inmuebles/${creado.id}`)
      .set('Authorization', `Bearer ${t}`)
      .expect(HttpStatus.OK);
    expect((detalle.body as InmuebleRespuesta).avaluo_catastral_centavos).toBe(
      AVALUO_400_MILLONES,
    );

    const lista = await request(app.getHttpServer())
      .get('/inmuebles')
      .set('Authorization', `Bearer ${t}`)
      .expect(HttpStatus.OK);
    const lis = lista.body as InmuebleRespuesta[];
    expect(lis).toHaveLength(1);
    expect(typeof lis[0].avaluo_catastral_centavos).toBe('number');
  });

  it('PATCH cambia solo lo que llega; null borra; omitir conserva', async () => {
    const t = await token();
    const creado = (
      await crear(t, {
        avaluo_catastral_centavos: AVALUO_400_MILLONES,
        avaluo_anio: 2024,
        valor_comercial_centavos: 50_000_000_000,
        barrio: 'Chapinero',
      }).expect(HttpStatus.CREATED)
    ).body as InmuebleRespuesta;

    const r1 = (
      await actualizar(t, creado.id, { barrio: 'Usaquén' }).expect(
        HttpStatus.OK,
      )
    ).body as InmuebleRespuesta;
    expect(r1.barrio).toBe('Usaquén');
    expect(r1.avaluo_catastral_centavos).toBe(AVALUO_400_MILLONES);
    expect(r1.valor_comercial_centavos).toBe(50_000_000_000);
    expect(r1.avaluo_anio).toBe(2024);

    const r2 = (
      await actualizar(t, creado.id, {
        valor_comercial_centavos: null,
        avaluo_catastral_centavos: 30_000_000_000,
      }).expect(HttpStatus.OK)
    ).body as InmuebleRespuesta;
    expect(r2.valor_comercial_centavos).toBeNull();
    expect(r2.avaluo_catastral_centavos).toBe(30_000_000_000);
    expect(r2.barrio).toBe('Usaquén');

    const r3 = (
      await actualizar(t, creado.id, {
        avaluo_catastral_centavos: null,
        avaluo_anio: null,
        barrio: null,
      }).expect(HttpStatus.OK)
    ).body as InmuebleRespuesta;
    expect(r3.avaluo_catastral_centavos).toBeNull();
    expect(r3.avaluo_anio).toBeNull();
    expect(r3.barrio).toBeNull();
  });

  it('avalúo sin año se acepta', async () => {
    const t = await token();
    const r = await crear(t, {
      avaluo_catastral_centavos: AVALUO_400_MILLONES,
    }).expect(HttpStatus.CREATED);
    expect((r.body as InmuebleRespuesta).avaluo_anio).toBeNull();
  });

  it.each([
    [
      'monto con centavos sueltos',
      { avaluo_catastral_centavos: 4_000_000_050 },
    ],
    ['monto cero', { valor_comercial_centavos: 0 }],
    ['monto negativo', { avaluo_catastral_centavos: -100 }],
    [
      'monto mayor que MAX_SAFE_INTEGER',
      { avaluo_catastral_centavos: 9_007_199_254_740_992 },
    ],
    ['monto como texto', { avaluo_catastral_centavos: '4000000000' }],
    ['año anterior a 2000', { avaluo_anio: 1999 }],
    ['año futuro', { avaluo_anio: anioActualEnBogota() + 1 }],
  ])('rechaza con 400: %s (crear y actualizar)', async (_caso, extra) => {
    const t = await token();
    await crear(t, extra).expect(HttpStatus.BAD_REQUEST);
    const creado = (await crear(t).expect(HttpStatus.CREATED))
      .body as InmuebleRespuesta;
    await actualizar(t, creado.id, extra).expect(HttpStatus.BAD_REQUEST);
  });

  it('eliminar un inmueble con avalúo responde sin romper la serialización', async () => {
    const t = await token();
    const creado = (
      await crear(t, { avaluo_catastral_centavos: AVALUO_400_MILLONES }).expect(
        HttpStatus.CREATED,
      )
    ).body as InmuebleRespuesta;
    await request(app.getHttpServer())
      .delete(`/inmuebles/${creado.id}/unidades/${creado.unidades[0].id}`)
      .set('Authorization', `Bearer ${t}`)
      .expect(HttpStatus.OK);
    const r = await request(app.getHttpServer())
      .delete(`/inmuebles/${creado.id}`)
      .set('Authorization', `Bearer ${t}`)
      .expect(HttpStatus.OK);
    expect((r.body as InmuebleRespuesta).avaluo_catastral_centavos).toBe(
      AVALUO_400_MILLONES,
    );
  });
});
