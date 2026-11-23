import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TipoUnidad } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  sumarDiasUTC,
  sumarMesesUTC,
} from '../src/common/fechas-contrato.util';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  contratoValido,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
  RespuestaCrearContrato,
  RespuestaCrearInmueble,
} from './helpers/crear-datos.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface CuerpoError {
  codigo: string;
  mensaje: string;
  detalles?: { tope_centavos: number; canon_centavos: number };
}

interface VistaPreviaRespuesta {
  canon_actual_centavos: number;
  canon_nuevo_centavos: number;
  tope_canon_centavos: number | null;
  supera_tope_legal: boolean;
  advertencias_tope: string[];
}

const AVALUO_40_MILLONES = 4_000_000_000; // tope = $800.000 = 80.000.000 centavos
const TOPE = 80_000_000;

function fechaISO(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** Todas las claves de un JSON, a cualquier profundidad. */
function clavesDe(valor: unknown, acumulado: string[] = []): string[] {
  if (Array.isArray(valor)) {
    valor.forEach((v) => clavesDe(v, acumulado));
  } else if (valor && typeof valor === 'object') {
    for (const [k, v] of Object.entries(valor)) {
      acumulado.push(k);
      clavesDe(v, acumulado);
    }
  }
  return acumulado;
}

describe('Tope del canon en contratos e incrementos (e2e, RP06-A)', () => {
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

  /** Arrendador con un apartamento único (con o sin avalúo de $40.000.000) y una ficha de inquilino. */
  async function escenario(conAvaluo = true) {
    contador += 1;
    const { access_token } = await registrarArrendador(
      app,
      `Arrendador ${contador}`,
      `tope-c-${contador}@correo.com`,
    );
    const inmueble = await crearInmueble(
      app,
      access_token,
      `TOPEC-${contador}`,
    );
    if (conAvaluo) {
      await request(app.getHttpServer())
        .patch(`/inmuebles/${inmueble.id}`)
        .set('Authorization', `Bearer ${access_token}`)
        .send({ avaluo_catastral_centavos: AVALUO_40_MILLONES })
        .expect(HttpStatus.OK);
    }
    const inquilino = await crearInquilino(app, access_token);
    return { token: access_token, inmueble, inquilino };
  }

  function postContrato(token: string, cuerpo: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/contratos')
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);
  }

  describe('crear contrato', () => {
    it('canon por encima del tope → 409 CANON_SUPERA_TOPE_LEGAL (con tope y canon) y no crea nada', async () => {
      const { token, inmueble, inquilino } = await escenario();
      const r = await postContrato(
        token,
        contratoValido(inmueble.unidades[0].id, inquilino.id, {
          canon_centavos: 90_000_000,
        }),
      ).expect(HttpStatus.CONFLICT);
      const cuerpo = r.body as CuerpoError;
      expect(cuerpo.codigo).toBe('CANON_SUPERA_TOPE_LEGAL');
      expect(cuerpo.detalles).toEqual({
        tope_centavos: TOPE,
        canon_centavos: 90_000_000,
      });
      expect(await prisma.contrato.count()).toBe(0);
    });

    it('con confirmar_supera_tope: true se crea normal (201)', async () => {
      const { token, inmueble, inquilino } = await escenario();
      const r = await postContrato(
        token,
        contratoValido(inmueble.unidades[0].id, inquilino.id, {
          canon_centavos: 90_000_000,
          confirmar_supera_tope: true,
        }),
      ).expect(HttpStatus.CREATED);
      expect((r.body as RespuestaCrearContrato).canon_centavos).toBe(
        90_000_000,
      );
      expect(await prisma.contrato.count()).toBe(1);
    });

    it('confirmar_supera_tope: false sigue siendo 409; un valor que no es boolean es 400', async () => {
      const { token, inmueble, inquilino } = await escenario();
      const base = contratoValido(inmueble.unidades[0].id, inquilino.id, {
        canon_centavos: 90_000_000,
      });
      await postContrato(token, {
        ...base,
        confirmar_supera_tope: false,
      }).expect(HttpStatus.CONFLICT);
      await postContrato(token, {
        ...base,
        confirmar_supera_tope: 'si',
      }).expect(HttpStatus.BAD_REQUEST);
    });

    it('un canon IGUAL al tope se crea sin confirmación', async () => {
      const { token, inmueble, inquilino } = await escenario();
      await postContrato(
        token,
        contratoValido(inmueble.unidades[0].id, inquilino.id, {
          canon_centavos: TOPE,
        }),
      ).expect(HttpStatus.CREATED);
    });

    it('sin datos de avalúo nada cambia: aunque el canon sea enorme se crea (201)', async () => {
      const { token, inmueble, inquilino } = await escenario(false);
      await postContrato(
        token,
        contratoValido(inmueble.unidades[0].id, inquilino.id, {
          canon_centavos: 900_000_000,
        }),
      ).expect(HttpStatus.CREATED);
    });

    it('con la sola plantilla de siempre y canon de prueba habitual (1.000.000) se crea (201)', async () => {
      const { token, inmueble, inquilino } = await escenario(true);
      await crearContrato(app, token, inmueble.unidades[0].id, inquilino.id);
    });

    it('un inmueble con 2 unidades no tiene tope: no se pide confirmación', async () => {
      const { token, inmueble, inquilino } = await escenario(true);
      await prisma.unidad.create({
        data: {
          inmueble_id: inmueble.id,
          nombre: 'Segunda',
          tipo: TipoUnidad.APARTAMENTO,
          canon_base_centavos: 0,
          acepta_mascotas: false,
          uso_permitido: 'RESIDENCIAL',
        },
      });
      await postContrato(
        token,
        contratoValido(inmueble.unidades[0].id, inquilino.id, {
          canon_centavos: 900_000_000,
        }),
      ).expect(HttpStatus.CREATED);
    });

    it('un local comercial no tiene tope (plantilla LOCAL_COMERCIAL)', async () => {
      contador += 1;
      const { access_token } = await registrarArrendador(
        app,
        `Arrendador ${contador}`,
        `tope-l-${contador}@correo.com`,
      );
      const creado = await request(app.getHttpServer())
        .post('/inmuebles')
        .set('Authorization', `Bearer ${access_token}`)
        .send({
          direccion: 'Carrera 7 # 10-20',
          ciudad: 'Bogota',
          matricula_inmobiliaria: `TOPEL-${contador}`,
          uso_unidad_principal: 'COMERCIAL',
          avaluo_catastral_centavos: AVALUO_40_MILLONES,
        })
        .expect(HttpStatus.CREATED);
      const inmueble = creado.body as RespuestaCrearInmueble;
      const inquilino = await crearInquilino(app, access_token);
      await postContrato(
        access_token,
        contratoValido(inmueble.unidades[0].id, inquilino.id, {
          tipo_plantilla: 'LOCAL_COMERCIAL',
          canon_centavos: 900_000_000,
        }),
      ).expect(HttpStatus.CREATED);
    });
  });

  describe('incremento', () => {
    async function contratoParaIncremento(canon: number, conAvaluo = true) {
      const e = await escenario(conAvaluo);
      const hoy = hoyEnBogota();
      const contrato = await crearContrato(
        app,
        e.token,
        e.inmueble.unidades[0].id,
        e.inquilino.id,
        {
          canon_centavos: canon,
          fecha_inicio: fechaISO(sumarMesesUTC(hoy, -13)),
          fecha_fin: fechaISO(sumarDiasUTC(sumarMesesUTC(hoy, 11), 0)),
        },
      );
      await prisma.configuracionIpc.create({
        data: { anio: hoy.getUTCFullYear() - 1, porcentaje: 5.1 },
      });
      return { ...e, contrato };
    }

    function vistaPrevia(token: string, id: string) {
      return request(app.getHttpServer())
        .get(`/contratos/${id}/incremento/vista-previa`)
        .set('Authorization', `Bearer ${token}`);
    }

    function aplicar(
      token: string,
      id: string,
      cuerpo: Record<string, unknown> = {},
    ) {
      return request(app.getHttpServer())
        .post(`/contratos/${id}/aplicar-incremento`)
        .set('Authorization', `Bearer ${token}`)
        .send(cuerpo);
    }

    it('la vista previa trae tope_canon_centavos, supera_tope_legal y advertencias_tope calculados con el canon NUEVO', async () => {
      const { token, contrato } = await contratoParaIncremento(79_000_000);
      const r = (await vistaPrevia(token, contrato.id).expect(HttpStatus.OK))
        .body as VistaPreviaRespuesta;
      expect(r.canon_actual_centavos).toBe(79_000_000);
      expect(r.canon_nuevo_centavos).toBe(83_029_000); // 79.000.000 + 5,1 %
      expect(r.tope_canon_centavos).toBe(TOPE);
      expect(r.supera_tope_legal).toBe(true); // el canon actual NO lo supera, el nuevo sí
      expect(r.advertencias_tope).toEqual(['AVALUO_SIN_ANIO']);
    });

    it('si el canon nuevo queda dentro del tope: supera_tope_legal false', async () => {
      const { token, contrato } = await contratoParaIncremento(50_000_000);
      const r = (await vistaPrevia(token, contrato.id).expect(HttpStatus.OK))
        .body as VistaPreviaRespuesta;
      expect(r.tope_canon_centavos).toBe(TOPE);
      expect(r.supera_tope_legal).toBe(false);
    });

    it('sin avalúo: tope null, supera false, sin advertencias (como antes)', async () => {
      const { token, contrato } = await contratoParaIncremento(
        79_000_000,
        false,
      );
      const r = (await vistaPrevia(token, contrato.id).expect(HttpStatus.OK))
        .body as VistaPreviaRespuesta;
      expect(r.tope_canon_centavos).toBeNull();
      expect(r.supera_tope_legal).toBe(false);
      expect(r.advertencias_tope).toEqual([]);
    });

    it('aplicar-incremento sin confirmación → 409 y NO cambia nada; con confirmar_supera_tope:true se aplica', async () => {
      const { token, contrato } = await contratoParaIncremento(79_000_000);

      const rechazo = await aplicar(token, contrato.id).expect(
        HttpStatus.CONFLICT,
      );
      const cuerpo = rechazo.body as CuerpoError;
      expect(cuerpo.codigo).toBe('CANON_SUPERA_TOPE_LEGAL');
      expect(cuerpo.detalles).toEqual({
        tope_centavos: TOPE,
        canon_centavos: 83_029_000,
      });
      const sinCambio = await prisma.contrato.findUniqueOrThrow({
        where: { id: contrato.id },
      });
      expect(sinCambio.canon_centavos).toBe(79_000_000);
      expect(await prisma.incrementoIPC.count()).toBe(0);

      const ok = await aplicar(token, contrato.id, {
        confirmar_supera_tope: true,
      }).expect(HttpStatus.CREATED);
      expect(
        (ok.body as { contrato: { canon_centavos: number } }).contrato
          .canon_centavos,
      ).toBe(83_029_000);
      expect(await prisma.incrementoIPC.count()).toBe(1);
    });

    it('un incremento que queda dentro del tope se aplica sin confirmación', async () => {
      const { token, contrato } = await contratoParaIncremento(50_000_000);
      await aplicar(token, contrato.id).expect(HttpStatus.CREATED);
    });

    it('sin avalúo, aplicar-incremento funciona como siempre', async () => {
      const { token, contrato } = await contratoParaIncremento(
        79_000_000,
        false,
      );
      await aplicar(token, contrato.id).expect(HttpStatus.CREATED);
    });

    it('el error de las reglas de siempre (p. ej. porcentaje mayor al IPC) sigue ganando al del tope', async () => {
      const { token, contrato } = await contratoParaIncremento(79_000_000);
      const r = await aplicar(token, contrato.id, { porcentaje: 9 }).expect(
        HttpStatus.BAD_REQUEST,
      );
      expect((r.body as CuerpoError).codigo).toBe('PORCENTAJE_SUPERIOR_AL_IPC');
    });
  });

  describe('el inquilino no ve nada del tope ni del avalúo (D-24)', () => {
    const PROHIBIDAS = /tope|avaluo|avalúo|valor_comercial|barrio/i;

    it('ningún endpoint de /inquilino/** devuelve esos campos', async () => {
      const { token, inmueble, inquilino } = await escenario();
      // Un contrato por encima del tope (confirmado), para que la información "exista" del lado del arrendador.
      const contrato = (
        await postContrato(
          token,
          contratoValido(inmueble.unidades[0].id, inquilino.id, {
            canon_centavos: 90_000_000,
            confirmar_supera_tope: true,
          }),
        ).expect(HttpStatus.CREATED)
      ).body as RespuestaCrearContrato;
      await request(app.getHttpServer())
        .patch(`/inmuebles/${inmueble.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ barrio: 'Chapinero', valor_comercial_centavos: 6_000_000_000 })
        .expect(HttpStatus.OK);

      const tokenInquilino = await autenticarInquilino(
        app,
        contrato.codigo_acceso?.codigo ?? '',
        'inq-tope-c@correo.com',
      );
      const rutas = [
        '/inquilino/contratos',
        `/inquilino/contratos/${contrato.id}`,
        `/inquilino/contratos/${contrato.id}/panel`,
        `/inquilino/contratos/${contrato.id}/estado-cuenta`,
        `/inquilino/contratos/${contrato.id}/documentos`,
        '/inquilino/mi-panel',
        '/inquilino/mi-contrato',
        '/inquilino/mi-contrato/estado-cuenta',
        '/inquilino/perfil',
      ];
      for (const ruta of rutas) {
        const r = await request(app.getHttpServer())
          .get(ruta)
          .set('Authorization', `Bearer ${tokenInquilino}`);
        expect([200, 404]).toContain(r.status);
        const claves = clavesDe(r.body);
        expect(claves.filter((k) => PROHIBIDAS.test(k))).toEqual([]);
        // Tampoco como texto suelto en la respuesta.
        expect(JSON.stringify(r.body)).not.toMatch(
          /tope_canon|CANON_SUPERA|avaluo_/i,
        );
      }

      // Y la ruta del arrendador no es accesible con su token.
      await request(app.getHttpServer())
        .get(`/unidades/${inmueble.unidades[0].id}/tope-canon`)
        .set('Authorization', `Bearer ${tokenInquilino}`)
        .expect(HttpStatus.UNAUTHORIZED);
    });
  });
});
