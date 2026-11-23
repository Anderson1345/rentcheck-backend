import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TipoUnidad, UsoPermitido } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { anioActualEnBogota } from '../src/inmueble/avaluo.util';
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

interface TopeRespuesta {
  aplica: boolean;
  tope_centavos: number | null;
  base: string | null;
  motivo_sin_tope: string | null;
  avaluo_anio: number | null;
  advertencias: string[];
}

const AVALUO_40_MILLONES = 4_000_000_000; // $40.000.000 → tope $800.000 (80.000.000 centavos)

describe('GET /unidades/:id/tope-canon (e2e, RP06-A)', () => {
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

  async function arrendador() {
    contador += 1;
    return registrarArrendador(
      app,
      `Arrendador ${contador}`,
      `tope-${contador}@correo.com`,
    );
  }

  function pedirTope(token: string, unidadId: string) {
    return request(app.getHttpServer())
      .get(`/unidades/${unidadId}/tope-canon`)
      .set('Authorization', `Bearer ${token}`);
  }

  function ponerAvaluo(
    token: string,
    inmuebleId: string,
    cuerpo: Record<string, unknown>,
  ) {
    return request(app.getHttpServer())
      .patch(`/inmuebles/${inmuebleId}`)
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo)
      .expect(HttpStatus.OK);
  }

  it('apartamento único con avalúo de $40.000.000 → tope $800.000', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    await ponerAvaluo(access_token, inmueble.id, {
      avaluo_catastral_centavos: AVALUO_40_MILLONES,
      avaluo_anio: anioActualEnBogota(),
    });

    const r = await pedirTope(access_token, inmueble.unidades[0].id).expect(
      HttpStatus.OK,
    );
    expect(r.body).toEqual({
      aplica: true,
      tope_centavos: 80_000_000,
      base: 'DOS_VECES_AVALUO',
      motivo_sin_tope: null,
      avaluo_anio: anioActualEnBogota(),
      advertencias: [],
    });
  });

  it('con valor comercial menor que 2 × avalúo manda el valor comercial', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    await ponerAvaluo(access_token, inmueble.id, {
      avaluo_catastral_centavos: AVALUO_40_MILLONES,
      avaluo_anio: anioActualEnBogota(),
      valor_comercial_centavos: 6_000_000_000,
    });
    const r = (
      await pedirTope(access_token, inmueble.unidades[0].id).expect(
        HttpStatus.OK,
      )
    ).body as TopeRespuesta;
    expect(r.base).toBe('VALOR_COMERCIAL_DECLARADO');
    expect(r.tope_centavos).toBe(60_000_000);
  });

  it('solo valor comercial → advertencia SIN_RESPALDO_CATASTRAL', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    await ponerAvaluo(access_token, inmueble.id, {
      valor_comercial_centavos: 6_000_000_000,
    });
    const r = (
      await pedirTope(access_token, inmueble.unidades[0].id).expect(
        HttpStatus.OK,
      )
    ).body as TopeRespuesta;
    expect(r.advertencias).toEqual(['SIN_RESPALDO_CATASTRAL']);
    expect(r.tope_centavos).toBe(60_000_000);
  });

  it('sin datos → aplica pero sin tope: SIN_AVALUO', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    const r = (
      await pedirTope(access_token, inmueble.unidades[0].id).expect(
        HttpStatus.OK,
      )
    ).body as TopeRespuesta;
    expect(r).toEqual({
      aplica: true,
      tope_centavos: null,
      base: null,
      motivo_sin_tope: 'SIN_AVALUO',
      avaluo_anio: null,
      advertencias: [],
    });
  });

  it('avalúo de un año anterior → advertencia AVALUO_DE_ANIO_ANTERIOR; sin año → AVALUO_SIN_ANIO', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    await ponerAvaluo(access_token, inmueble.id, {
      avaluo_catastral_centavos: AVALUO_40_MILLONES,
      avaluo_anio: anioActualEnBogota() - 1,
    });
    const anterior = (
      await pedirTope(access_token, inmueble.unidades[0].id).expect(
        HttpStatus.OK,
      )
    ).body as TopeRespuesta;
    expect(anterior.advertencias).toEqual(['AVALUO_DE_ANIO_ANTERIOR']);
    expect(anterior.tope_centavos).toBe(80_000_000);

    await ponerAvaluo(access_token, inmueble.id, { avaluo_anio: null });
    const sinAnio = (
      await pedirTope(access_token, inmueble.unidades[0].id).expect(
        HttpStatus.OK,
      )
    ).body as TopeRespuesta;
    expect(sinAnio.advertencias).toEqual(['AVALUO_SIN_ANIO']);
  });

  it('local comercial → aplica:false, NO_APLICA', async () => {
    const { access_token } = await arrendador();
    const creado = await request(app.getHttpServer())
      .post('/inmuebles')
      .set('Authorization', `Bearer ${access_token}`)
      .send({
        direccion: 'Carrera 7 # 10-20',
        ciudad: 'Bogota',
        matricula_inmobiliaria: `TOPE-L-${contador}`,
        uso_unidad_principal: 'COMERCIAL',
        avaluo_catastral_centavos: AVALUO_40_MILLONES,
      })
      .expect(HttpStatus.CREATED);
    const unidadId = (creado.body as { unidades: Array<{ id: string }> })
      .unidades[0].id;
    const r = (await pedirTope(access_token, unidadId).expect(HttpStatus.OK))
      .body as TopeRespuesta;
    expect(r).toMatchObject({
      aplica: false,
      tope_centavos: null,
      motivo_sin_tope: 'NO_APLICA',
    });
  });

  it('parqueadero → NO_APLICA', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    await prisma.unidad.update({
      where: { id: inmueble.unidades[0].id },
      data: {
        tipo: TipoUnidad.PARQUEADERO,
        uso_permitido: UsoPermitido.COMERCIAL,
      },
    });
    const r = (
      await pedirTope(access_token, inmueble.unidades[0].id).expect(
        HttpStatus.OK,
      )
    ).body as TopeRespuesta;
    expect(r.aplica).toBe(false);
    expect(r.motivo_sin_tope).toBe('NO_APLICA');
  });

  it('habitación → PARTE_DEL_INMUEBLE con NO_HAY_FORMULA_OFICIAL_DE_REPARTO', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    await ponerAvaluo(access_token, inmueble.id, {
      avaluo_catastral_centavos: AVALUO_40_MILLONES,
    });
    await prisma.unidad.update({
      where: { id: inmueble.unidades[0].id },
      data: { tipo: TipoUnidad.HABITACION },
    });
    const r = (
      await pedirTope(access_token, inmueble.unidades[0].id).expect(
        HttpStatus.OK,
      )
    ).body as TopeRespuesta;
    expect(r).toEqual({
      aplica: true,
      tope_centavos: null,
      base: null,
      motivo_sin_tope: 'PARTE_DEL_INMUEBLE',
      avaluo_anio: null,
      advertencias: ['NO_HAY_FORMULA_OFICIAL_DE_REPARTO'],
    });
  });

  it('inmueble con 2 unidades → PARTE_DEL_INMUEBLE para ambas', async () => {
    const { access_token } = await arrendador();
    const inmueble = await crearInmueble(app, access_token, `TOPE-${contador}`);
    await ponerAvaluo(access_token, inmueble.id, {
      avaluo_catastral_centavos: AVALUO_40_MILLONES,
    });
    const segunda = await prisma.unidad.create({
      data: {
        inmueble_id: inmueble.id,
        nombre: 'Segunda',
        tipo: TipoUnidad.APARTAMENTO,
        canon_base_centavos: 0,
        acepta_mascotas: false,
        uso_permitido: UsoPermitido.RESIDENCIAL,
      },
    });
    for (const id of [inmueble.unidades[0].id, segunda.id]) {
      const r = (await pedirTope(access_token, id).expect(HttpStatus.OK))
        .body as TopeRespuesta;
      expect(r.motivo_sin_tope).toBe('PARTE_DEL_INMUEBLE');
      expect(r.tope_centavos).toBeNull();
    }
  });

  it('una unidad de otro arrendador responde 404 (igual que una inexistente)', async () => {
    const dueno = await arrendador();
    const otro = await arrendador();
    const inmueble = await crearInmueble(
      app,
      dueno.access_token,
      `TOPE-${contador}`,
    );
    await pedirTope(otro.access_token, inmueble.unidades[0].id).expect(
      HttpStatus.NOT_FOUND,
    );
    await pedirTope(
      otro.access_token,
      '00000000-0000-4000-8000-000000000000',
    ).expect(HttpStatus.NOT_FOUND);
    await pedirTope(otro.access_token, 'no-es-un-uuid').expect(
      HttpStatus.NOT_FOUND,
    );
  });

  it('sin token es 401, y un token de inquilino tampoco entra', async () => {
    const dueno = await arrendador();
    const inmueble = await crearInmueble(
      app,
      dueno.access_token,
      `TOPE-${contador}`,
    );
    await request(app.getHttpServer())
      .get(`/unidades/${inmueble.unidades[0].id}/tope-canon`)
      .expect(HttpStatus.UNAUTHORIZED);

    const inquilino = await crearInquilino(app, dueno.access_token);
    const contrato = await crearContrato(
      app,
      dueno.access_token,
      inmueble.unidades[0].id,
      inquilino.id,
    );
    const tokenInquilino = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      'inq-tope@correo.com',
    );
    // El ArrendadorGuard rechaza con 401 un token que no es de arrendador.
    await pedirTope(tokenInquilino, inmueble.unidades[0].id).expect(
      HttpStatus.UNAUTHORIZED,
    );
  });
});
