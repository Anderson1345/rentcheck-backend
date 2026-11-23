import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TipoUnidad, UsoPermitido } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  contratoValido,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface CuerpoError {
  codigo: string;
  detalles?: { tope_centavos: number; canon_centavos: number };
}

const AVALUO_40_MILLONES = 4_000_000_000; // tope = $800.000 = 80.000.000 centavos
const TOPE = 80_000_000;

describe('Corrección de contrato: tope legal del canon (e2e, RP08-A)', () => {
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

  /** Vivienda única, con o sin avalúo de $40.000.000, y un contrato SIN vincular con el canon dado. */
  async function escenario(
    opciones: { avaluo?: boolean; canon?: number } = {},
  ) {
    const { avaluo = true, canon = 50_000_000 } = opciones;
    contador += 1;
    const { access_token } = await registrarArrendador(
      app,
      `Arrendador ${contador}`,
      `corr-tope-${contador}@correo.com`,
    );
    const inmueble = await crearInmueble(app, access_token, `CT-${contador}`);
    if (avaluo) {
      await request(app.getHttpServer())
        .patch(`/inmuebles/${inmueble.id}`)
        .set('Authorization', `Bearer ${access_token}`)
        .send({ avaluo_catastral_centavos: AVALUO_40_MILLONES })
        .expect(HttpStatus.OK);
    }
    const inquilino = await crearInquilino(app, access_token);
    const contrato = await crearContrato(
      app,
      access_token,
      inmueble.unidades[0].id,
      inquilino.id,
      { canon_centavos: canon },
    );
    return { token: access_token, inmueble, inquilino, contrato };
  }

  function corregir(
    token: string,
    id: string,
    cuerpo: Record<string, unknown>,
  ) {
    return request(app.getHttpServer())
      .patch(`/contratos/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);
  }

  const canonEnBase = async (id: string) =>
    (await prisma.contrato.findUniqueOrThrow({ where: { id } })).canon_centavos;

  it('canon por encima del tope → 409 CANON_SUPERA_TOPE_LEGAL (con tope y canon) y no cambia nada', async () => {
    const { token, contrato } = await escenario();
    const versionesAntes = await prisma.documentoContrato.count();
    const r = await corregir(token, contrato.id, {
      canon_centavos: 90_000_000,
    }).expect(HttpStatus.CONFLICT);
    const cuerpo = r.body as CuerpoError;
    expect(cuerpo.codigo).toBe('CANON_SUPERA_TOPE_LEGAL');
    expect(cuerpo.detalles).toEqual({
      tope_centavos: TOPE,
      canon_centavos: 90_000_000,
    });
    expect(await canonEnBase(contrato.id)).toBe(50_000_000);
    expect(await prisma.documentoContrato.count()).toBe(versionesAntes);
  });

  it('con confirmar_supera_tope: true se corrige (200)', async () => {
    const { token, contrato } = await escenario();
    await corregir(token, contrato.id, {
      canon_centavos: 90_000_000,
      confirmar_supera_tope: true,
    }).expect(HttpStatus.OK);
    expect(await canonEnBase(contrato.id)).toBe(90_000_000);
  });

  it('confirmar_supera_tope: false sigue siendo 409; un valor que no es boolean es 400', async () => {
    const { token, contrato } = await escenario();
    await corregir(token, contrato.id, {
      canon_centavos: 90_000_000,
      confirmar_supera_tope: false,
    }).expect(HttpStatus.CONFLICT);
    await corregir(token, contrato.id, {
      canon_centavos: 90_000_000,
      confirmar_supera_tope: 'si',
    }).expect(HttpStatus.BAD_REQUEST);
    expect(await canonEnBase(contrato.id)).toBe(50_000_000);
  });

  it('un canon IGUAL al tope pasa sin confirmación', async () => {
    const { token, contrato } = await escenario();
    await corregir(token, contrato.id, { canon_centavos: TOPE }).expect(
      HttpStatus.OK,
    );
    expect(await canonEnBase(contrato.id)).toBe(TOPE);
  });

  it('un canon por debajo del tope pasa sin confirmación', async () => {
    const { token, contrato } = await escenario({ canon: 70_000_000 });
    await corregir(token, contrato.id, { canon_centavos: 60_000_000 }).expect(
      HttpStatus.OK,
    );
  });

  it('sin avalúo (sin tope) nada cambia: aunque el canon sea enorme se corrige', async () => {
    const { token, contrato } = await escenario({ avaluo: false });
    await corregir(token, contrato.id, { canon_centavos: 900_000_000 }).expect(
      HttpStatus.OK,
    );
    expect(await canonEnBase(contrato.id)).toBe(900_000_000);
  });

  it('un inmueble con 2 unidades no tiene tope: no se pide confirmación', async () => {
    const { token, inmueble, contrato } = await escenario();
    await prisma.unidad.create({
      data: {
        inmueble_id: inmueble.id,
        nombre: 'Segunda',
        tipo: TipoUnidad.APARTAMENTO,
        canon_base_centavos: 0,
        acepta_mascotas: false,
        uso_permitido: UsoPermitido.RESIDENCIAL,
      },
    });
    await corregir(token, contrato.id, { canon_centavos: 900_000_000 }).expect(
      HttpStatus.OK,
    );
  });

  it('plantilla de local comercial: sin aviso aunque el inmueble tenga avalúo', async () => {
    contador += 1;
    const { access_token } = await registrarArrendador(
      app,
      `Arrendador ${contador}`,
      `corr-tope-l-${contador}@correo.com`,
    );
    const creado = await request(app.getHttpServer())
      .post('/inmuebles')
      .set('Authorization', `Bearer ${access_token}`)
      .send({
        direccion: 'Carrera 7 # 10-20',
        ciudad: 'Bogota',
        matricula_inmobiliaria: `CTL-${contador}`,
        uso_unidad_principal: 'COMERCIAL',
        avaluo_catastral_centavos: AVALUO_40_MILLONES,
      })
      .expect(HttpStatus.CREATED);
    const inmueble = creado.body as { unidades: Array<{ id: string }> };
    const inquilino = await crearInquilino(app, access_token);
    const contrato = (
      await request(app.getHttpServer())
        .post('/contratos')
        .set('Authorization', `Bearer ${access_token}`)
        .send(
          contratoValido(inmueble.unidades[0].id, inquilino.id, {
            tipo_plantilla: 'LOCAL_COMERCIAL',
            canon_centavos: 50_000_000,
          }),
        )
        .expect(HttpStatus.CREATED)
    ).body as { id: string };
    await corregir(access_token, contrato.id, {
      canon_centavos: 900_000_000,
    }).expect(HttpStatus.OK);
  });

  it('plantilla de parqueadero: sin aviso aunque el inmueble tenga avalúo', async () => {
    contador += 1;
    const { access_token } = await registrarArrendador(
      app,
      `Arrendador ${contador}`,
      `corr-tope-p-${contador}@correo.com`,
    );
    const inmueble = await crearInmueble(app, access_token, `CTP-${contador}`);
    await request(app.getHttpServer())
      .patch(`/inmuebles/${inmueble.id}`)
      .set('Authorization', `Bearer ${access_token}`)
      .send({ avaluo_catastral_centavos: AVALUO_40_MILLONES })
      .expect(HttpStatus.OK);
    await prisma.unidad.update({
      where: { id: inmueble.unidades[0].id },
      data: {
        tipo: TipoUnidad.PARQUEADERO,
        uso_permitido: UsoPermitido.COMERCIAL,
      },
    });
    const inquilino = await crearInquilino(app, access_token);
    const contrato = (
      await request(app.getHttpServer())
        .post('/contratos')
        .set('Authorization', `Bearer ${access_token}`)
        .send(
          contratoValido(inmueble.unidades[0].id, inquilino.id, {
            tipo_plantilla: 'PARQUEADERO',
            canon_centavos: 50_000_000,
          }),
        )
        .expect(HttpStatus.CREATED)
    ).body as { id: string };
    await corregir(access_token, contrato.id, {
      canon_centavos: 900_000_000,
    }).expect(HttpStatus.OK);
  });

  it('otro campo con el canon ya por encima del tope (confirmado al crear) no vuelve a pedir confirmación', async () => {
    const { token, inmueble, inquilino } = await escenario();
    const caro = (
      await request(app.getHttpServer())
        .post('/contratos')
        .set('Authorization', `Bearer ${token}`)
        .send(
          contratoValido(
            // Otra unidad del mismo arrendador: una vivienda nueva con avalúo.
            (await crearOtraVivienda(token)).unidadId,
            inquilino.id,
            { canon_centavos: 90_000_000, confirmar_supera_tope: true },
          ),
        )
        .expect(HttpStatus.CREATED)
    ).body as { id: string };
    void inmueble;
    // Cambiar solo el día de pago: el canon no cambia, no hay aviso.
    await corregir(token, caro.id, { dia_pago: 7 }).expect(HttpStatus.OK);
    // Reenviar el mismo canon tampoco.
    await corregir(token, caro.id, { canon_centavos: 90_000_000 }).expect(
      HttpStatus.OK,
    );
  });

  async function crearOtraVivienda(token: string) {
    contador += 1;
    const inmueble = await crearInmueble(app, token, `CTO-${contador}`);
    await request(app.getHttpServer())
      .patch(`/inmuebles/${inmueble.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ avaluo_catastral_centavos: AVALUO_40_MILLONES })
      .expect(HttpStatus.OK);
    return { unidadId: inmueble.unidades[0].id };
  }

  describe('orden de reglas: las demás validaciones primero', () => {
    it('un contrato ya vinculado responde CONTRATO_YA_VINCULADO, no el aviso del tope', async () => {
      const { token, contrato } = await escenario();
      await prisma.contrato.update({
        where: { id: contrato.id },
        data: { vinculado_en: new Date() },
      });
      const r = await corregir(token, contrato.id, {
        canon_centavos: 90_000_000,
      }).expect(HttpStatus.CONFLICT);
      expect((r.body as CuerpoError).codigo).toBe('CONTRATO_YA_VINCULADO');
    });

    it('un depósito no permitido en vivienda responde DEPOSITO_NO_PERMITIDO_VIVIENDA, no el aviso del tope', async () => {
      const { token, contrato } = await escenario();
      const r = await corregir(token, contrato.id, {
        canon_centavos: 90_000_000,
        deposito_centavos: 5_000_000,
      }).expect(HttpStatus.BAD_REQUEST);
      expect((r.body as CuerpoError).codigo).toBe(
        'DEPOSITO_NO_PERMITIDO_VIVIENDA',
      );
    });

    it('una fecha de fin pasada responde FECHA_FIN_PASADA, no el aviso del tope', async () => {
      const { token, contrato } = await escenario();
      const r = await corregir(token, contrato.id, {
        canon_centavos: 90_000_000,
        fecha_inicio: '2020-01-01',
        fecha_fin: '2020-12-31',
      }).expect(HttpStatus.BAD_REQUEST);
      expect((r.body as CuerpoError).codigo).toBe('FECHA_FIN_PASADA');
    });
  });

  it('confirmar_supera_tope solo no basta: sigue siendo SIN_CAMPOS (no es un campo corregible)', async () => {
    const { token, contrato } = await escenario();
    const r = await corregir(token, contrato.id, {
      confirmar_supera_tope: true,
    }).expect(HttpStatus.BAD_REQUEST);
    expect((r.body as CuerpoError).codigo).toBe('SIN_CAMPOS');
  });

  it('un contrato de otro arrendador sigue siendo 404 (el tope no cambia la autorización)', async () => {
    const dueno = await escenario();
    contador += 1;
    const otro = await registrarArrendador(
      app,
      `Otro ${contador}`,
      `corr-tope-o-${contador}@correo.com`,
    );
    await corregir(otro.access_token, dueno.contrato.id, {
      canon_centavos: 90_000_000,
    }).expect(HttpStatus.NOT_FOUND);
  });
});
