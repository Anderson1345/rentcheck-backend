import { randomUUID } from 'crypto';
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { EstadoContrato } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { calcularCanonNuevo } from '../src/common/canon-incremento.util';
import {
  sumarDiasUTC,
  sumarMesesUTC,
} from '../src/common/fechas-contrato.util';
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
import { fechaISO } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

// B-90: vistas previas de incremento y prórroga (solo lectura). Con reloj falso: hoy es el 15/03/2027
// (Bogotá); las fechas de cada contrato salen de ese "hoy".
const AHORA = new Date('2027-03-15T17:00:00.000Z');
function instalarReloj(): void {
  jest.useFakeTimers({
    now: AHORA,
    advanceTimers: true,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

const OK: number = HttpStatus.OK;
const CREADO: number = HttpStatus.CREATED;
const MALA_PETICION: number = HttpStatus.BAD_REQUEST;
const NO_AUTORIZADO: number = HttpStatus.UNAUTHORIZED;
const NO_ENCONTRADO: number = HttpStatus.NOT_FOUND;
const CONFLICTO: number = HttpStatus.CONFLICT;

interface CuerpoError {
  statusCode: number;
  codigo: string;
  detalles?: unknown;
}

interface VistaIncremento {
  canon_actual_centavos: number;
  canon_nuevo_centavos: number;
  porcentaje: number;
  fecha_efectiva: string;
}

interface VistaProrroga {
  fecha_fin_actual: string;
  fecha_fin_nueva: string;
  meses: number;
}

describe('Vistas previas de incremento y prórroga (e2e, B-90)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let almacenamiento: AlmacenamientoService;
  let contador = 0;

  beforeEach(async () => {
    instalarReloj();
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
    jest.useRealTimers();
    await prisma.$connect();
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  async function prepararContrato(opciones: {
    inicio: Date;
    fin: Date;
    tipoPlantilla?: string;
    canon?: number;
  }) {
    contador += 1;
    const sufijo = `${contador}`;
    const registro = await registrarArrendador(
      app,
      `Arrendador ${sufijo}`,
      `vista-${sufijo}@correo.com`,
    );
    const token = registro.access_token;
    // Una plantilla de local comercial exige una unidad comercial.
    const inmueble =
      opciones.tipoPlantilla === 'LOCAL_COMERCIAL'
        ? ((
            await request(app.getHttpServer())
              .post('/inmuebles')
              .set('Authorization', `Bearer ${token}`)
              .send({
                direccion: 'Carrera 7 # 10-20',
                ciudad: 'Bogota',
                matricula_inmobiliaria: `VISTA-${sufijo}`,
                uso_unidad_principal: 'COMERCIAL',
              })
              .expect(HttpStatus.CREATED)
          ).body as Awaited<ReturnType<typeof crearInmueble>>)
        : await crearInmueble(app, token, `VISTA-${sufijo}`);
    const inquilino = await crearInquilino(app, token);
    const hoy = hoyEnBogota();
    // La API no crea contratos con fecha_fin pasada ni de hoy: se crean vigentes y se ajusta la fecha.
    const finFuturo = opciones.fin.getTime() > hoy.getTime();
    const contrato = await crearContrato(
      app,
      token,
      inmueble.unidades[0].id,
      inquilino.id,
      {
        fecha_inicio: fechaISO(opciones.inicio),
        fecha_fin: fechaISO(finFuturo ? opciones.fin : sumarDiasUTC(hoy, 365)),
        canon_centavos: opciones.canon ?? 1_000_000,
        ...(opciones.tipoPlantilla
          ? { tipo_plantilla: opciones.tipoPlantilla }
          : {}),
      },
    );
    if (!finFuturo) {
      await prisma.contrato.update({
        where: { id: contrato.id },
        data: { fecha_fin: opciones.fin },
      });
    }
    return { token, contrato, codigo: contrato.codigo_acceso?.codigo ?? '' };
  }

  /** 13 meses de antigüedad y término de 24 meses: ya se puede aplicar un incremento. */
  function contratoElegible(
    extra: { tipoPlantilla?: string; canon?: number } = {},
  ) {
    const hoy = hoyEnBogota();
    return prepararContrato({
      inicio: sumarMesesUTC(hoy, -13),
      fin: sumarMesesUTC(hoy, 11),
      ...extra,
    });
  }

  /** Término inicial de 12 meses que vence dentro de un mes (ventana de prórroga abierta). */
  function contratoEnVentana() {
    const hoy = hoyEnBogota();
    const inicio = sumarMesesUTC(hoy, -11);
    return prepararContrato({
      inicio,
      fin: sumarDiasUTC(sumarMesesUTC(inicio, 12), -1),
    });
  }

  async function configurarIpc(porcentaje = 5.1) {
    await prisma.configuracionIpc.create({
      data: { anio: hoyEnBogota().getUTCFullYear() - 1, porcentaje },
    });
  }

  const vistaIncremento = (
    token: string,
    id: string,
    porcentaje?: string | number,
  ) =>
    request(app.getHttpServer())
      .get(`/contratos/${id}/incremento/vista-previa`)
      .query(porcentaje === undefined ? {} : { porcentaje })
      .set('Authorization', `Bearer ${token}`);

  const vistaProrroga = (token: string, id: string, meses?: string | number) =>
    request(app.getHttpServer())
      .get(`/contratos/${id}/prorroga/vista-previa`)
      .query(meses === undefined ? {} : { meses })
      .set('Authorization', `Bearer ${token}`);

  const postIncremento = (token: string, id: string, cuerpo?: object) => {
    const peticion = request(app.getHttpServer())
      .post(`/contratos/${id}/aplicar-incremento`)
      .set('Authorization', `Bearer ${token}`);
    return cuerpo ? peticion.send(cuerpo) : peticion;
  };

  const postProrroga = (token: string, id: string, cuerpo?: object) => {
    const peticion = request(app.getHttpServer())
      .post(`/contratos/${id}/prorrogar`)
      .set('Authorization', `Bearer ${token}`);
    return cuerpo ? peticion.send(cuerpo) : peticion;
  };

  /** Todo lo que un incremento o una prórroga podrían escribir. */
  async function fotografiaDeLaBase(contratoId: string) {
    return {
      contrato: await prisma.contrato.findUniqueOrThrow({
        where: { id: contratoId },
      }),
      contratos: await prisma.contrato.count(),
      documentos: await prisma.documentoContrato.count(),
      incrementos: await prisma.incrementoIPC.count(),
      prorrogas: await prisma.prorroga.count(),
      alertas: await prisma.alerta.count(),
    };
  }

  // ------------------------------------------------------------------
  describe('incremento/vista-previa', () => {
    it('caso feliz sin porcentaje: IPC del año anterior, canon nuevo y fecha efectiva de hoy', async () => {
      await configurarIpc(5.1);
      const { token, contrato } = await contratoElegible();
      const respuesta = await vistaIncremento(token, contrato.id).expect(OK);
      expect(respuesta.body).toEqual({
        canon_actual_centavos: 1_000_000,
        canon_nuevo_centavos: 1_051_000,
        porcentaje: 5.1,
        fecha_efectiva: '2027-03-15T00:00:00.000Z',
        // RP06-A: el inmueble de la prueba no tiene avalúo, así que no hay tope.
        tope_canon_centavos: null,
        supera_tope_legal: false,
        advertencias_tope: [],
      });
    });

    it('porcentaje explícito en vivienda (menor o igual al IPC)', async () => {
      await configurarIpc(5.1);
      const { token, contrato } = await contratoElegible();
      const cuerpo = (await vistaIncremento(token, contrato.id, '4').expect(OK))
        .body as VistaIncremento;
      expect(cuerpo).toMatchObject({
        canon_actual_centavos: 1_000_000,
        canon_nuevo_centavos: 1_040_000,
        porcentaje: 4,
      });
    });

    it('local comercial: acepta un porcentaje por encima del IPC', async () => {
      await configurarIpc(5.1);
      const { token, contrato } = await contratoElegible({
        tipoPlantilla: 'LOCAL_COMERCIAL',
      });
      const cuerpo = (await vistaIncremento(token, contrato.id, '8').expect(OK))
        .body as VistaIncremento;
      expect(cuerpo.canon_nuevo_centavos).toBe(1_080_000);
      expect(cuerpo.porcentaje).toBe(8);
    });

    it('redondea igual que el servidor (half up al centavo, sin flotantes)', async () => {
      await configurarIpc(5.1);
      const { token, contrato } = await contratoElegible({ canon: 1_234_567 });
      const cuerpo = (await vistaIncremento(token, contrato.id).expect(OK))
        .body as VistaIncremento;
      expect(cuerpo.canon_nuevo_centavos).toBe(
        calcularCanonNuevo(1_234_567, 5.1),
      );
      expect(cuerpo.canon_nuevo_centavos).toBe(1_297_530);
    });

    describe('mismos errores y códigos que el POST', () => {
      /** Vista previa y POST con la misma entrada: mismo estado HTTP, código y detalles. */
      async function igualQueElPost(
        token: string,
        id: string,
        porcentaje: string | number | undefined,
        estado: number,
        codigo: string,
      ) {
        const vista = await vistaIncremento(token, id, porcentaje).expect(
          estado,
        );
        const post = await postIncremento(
          token,
          id,
          porcentaje === undefined
            ? undefined
            : { porcentaje: Number(porcentaje) },
        );
        const vistaError = vista.body as CuerpoError;
        const postError = post.body as CuerpoError;
        expect(post.status).toBe(estado);
        expect(vistaError.codigo).toBe(codigo);
        expect(postError.codigo).toBe(codigo);
        expect(vistaError.detalles).toEqual(postError.detalles);
        return vistaError;
      }

      it('CONTRATO_NO_ACTIVO', async () => {
        await configurarIpc();
        const { token, contrato } = await contratoElegible();
        await prisma.contrato.update({
          where: { id: contrato.id },
          data: { estado: EstadoContrato.VENCIDO },
        });
        await igualQueElPost(
          token,
          contrato.id,
          undefined,
          CONFLICTO,
          'CONTRATO_NO_ACTIVO',
        );
      });

      it('INCREMENTO_ANTES_DE_12_MESES (con la fecha desde la que se puede)', async () => {
        await configurarIpc();
        const hoy = hoyEnBogota();
        const { token, contrato } = await prepararContrato({
          inicio: sumarMesesUTC(hoy, -6),
          fin: sumarMesesUTC(hoy, 6),
        });
        const error = await igualQueElPost(
          token,
          contrato.id,
          undefined,
          CONFLICTO,
          'INCREMENTO_ANTES_DE_12_MESES',
        );
        expect(error.detalles).toEqual({
          puede_aplicarse_desde: fechaISO(
            sumarMesesUTC(sumarMesesUTC(hoy, -6), 12),
          ),
        });
      });

      it('IPC_NO_CONFIGURADO (con el año que falta)', async () => {
        const { token, contrato } = await contratoElegible();
        const error = await igualQueElPost(
          token,
          contrato.id,
          undefined,
          CONFLICTO,
          'IPC_NO_CONFIGURADO',
        );
        expect(error.detalles).toEqual({ anio: 2026 });
      });

      it('PORCENTAJE_SUPERIOR_AL_IPC en vivienda (400)', async () => {
        await configurarIpc(5.1);
        const { token, contrato } = await contratoElegible();
        const error = await igualQueElPost(
          token,
          contrato.id,
          '6',
          MALA_PETICION,
          'PORCENTAJE_SUPERIOR_AL_IPC',
        );
        expect(error.detalles).toEqual({ ipc_referencia_porcentaje: 5.1 });
      });

      it.each(['0', '-1', '100.5', '5.123', 'abc'])(
        'porcentaje inválido (%s): 400 VALIDACION',
        async (valor) => {
          await configurarIpc();
          const { token, contrato } = await contratoElegible({
            tipoPlantilla: 'LOCAL_COMERCIAL',
          });
          const vista = await vistaIncremento(token, contrato.id, valor).expect(
            MALA_PETICION,
          );
          expect((vista.body as CuerpoError).codigo).toBe('VALIDACION');
        },
      );
    });

    it('no escribe nada: ni contrato, ni documento, ni otrosí, ni alerta, ni archivo', async () => {
      await configurarIpc();
      const { token, contrato } = await contratoElegible();
      const subir = jest.spyOn(almacenamiento, 'subirArchivo');
      const antes = await fotografiaDeLaBase(contrato.id);

      await vistaIncremento(token, contrato.id).expect(OK);
      await vistaIncremento(token, contrato.id, '3').expect(OK);
      await vistaIncremento(token, contrato.id, '9').expect(MALA_PETICION);

      expect(await fotografiaDeLaBase(contrato.id)).toEqual(antes);
      expect(subir).not.toHaveBeenCalled();
    });

    it('equivalencia con el POST: misma entrada, mismo canon nuevo, porcentaje y fecha', async () => {
      await configurarIpc(5.1);
      for (const porcentaje of [undefined, 3.25, 5]) {
        const { token, contrato } = await contratoElegible({
          canon: 1_333_333,
        });
        const vista = (
          await vistaIncremento(token, contrato.id, porcentaje).expect(OK)
        ).body as VistaIncremento;
        const post = (
          await postIncremento(
            token,
            contrato.id,
            porcentaje === undefined ? undefined : { porcentaje },
          ).expect(CREADO)
        ).body as {
          incremento_ipc: {
            canon_anterior_centavos: number;
            canon_nuevo_centavos: number;
            porcentaje_ipc_aplicado: string | number;
            fecha_aplicacion: string;
          };
        };
        expect(vista.canon_actual_centavos).toBe(
          post.incremento_ipc.canon_anterior_centavos,
        );
        expect(vista.canon_nuevo_centavos).toBe(
          post.incremento_ipc.canon_nuevo_centavos,
        );
        expect(vista.porcentaje).toBe(
          Number(post.incremento_ipc.porcentaje_ipc_aplicado),
        );
        expect(vista.fecha_efectiva).toBe(post.incremento_ipc.fecha_aplicacion);
      }
    });

    it('contrato ajeno o inexistente: 404; con token de inquilino o sin sesión: 401', async () => {
      await configurarIpc();
      const uno = await contratoElegible();
      const otro = await contratoElegible();
      await vistaIncremento(otro.token, uno.contrato.id).expect(NO_ENCONTRADO);
      await vistaIncremento(uno.token, randomUUID()).expect(NO_ENCONTRADO);

      const inquilino = await autenticarInquilino(
        app,
        uno.codigo,
        'vista-inq-1@correo.com',
      );
      // ArrendadorGuard: un token que no es de arrendador es 401, igual que en el resto de /contratos.
      await vistaIncremento(inquilino, uno.contrato.id).expect(NO_AUTORIZADO);
      await request(app.getHttpServer())
        .get(`/contratos/${uno.contrato.id}/incremento/vista-previa`)
        .expect(NO_AUTORIZADO);
    });
  });

  // ------------------------------------------------------------------
  describe('prorroga/vista-previa', () => {
    it('caso feliz sin meses: por el término inicial (12), contado desde la fecha de fin actual', async () => {
      const { token, contrato } = await contratoEnVentana();
      const antes = await prisma.contrato.findUniqueOrThrow({
        where: { id: contrato.id },
      });
      const cuerpo = (await vistaProrroga(token, contrato.id).expect(OK))
        .body as VistaProrroga;
      expect(cuerpo).toEqual({
        fecha_fin_actual: `${fechaISO(antes.fecha_fin)}T00:00:00.000Z`,
        fecha_fin_nueva: `${fechaISO(sumarMesesUTC(antes.fecha_fin, 12))}T00:00:00.000Z`,
        meses: 12,
      });
    });

    it('meses explícitos', async () => {
      const { token, contrato } = await contratoEnVentana();
      const cuerpo = (await vistaProrroga(token, contrato.id, '6').expect(OK))
        .body as VistaProrroga;
      expect(cuerpo.meses).toBe(6);
      const antes = await prisma.contrato.findUniqueOrThrow({
        where: { id: contrato.id },
      });
      expect(cuerpo.fecha_fin_nueva.slice(0, 10)).toBe(
        fechaISO(sumarMesesUTC(antes.fecha_fin, 6)),
      );
    });

    it('la segunda prórroga usa el término inicial, no el ya alargado', async () => {
      const hoy = hoyEnBogota();
      const finActual = sumarDiasUTC(hoy, 20);
      const inicio = sumarMesesUTC(sumarDiasUTC(finActual, 1), -24);
      const { token, contrato } = await prepararContrato({
        inicio,
        fin: finActual,
      });
      await prisma.prorroga.create({
        data: {
          contrato_id: contrato.id,
          fecha_aplicacion: sumarMesesUTC(hoy, -12),
          fecha_fin_anterior: sumarDiasUTC(sumarMesesUTC(inicio, 12), -1),
          fecha_fin_nueva: finActual,
          meses: 12,
          tipo: 'MANUAL',
        },
      });
      const cuerpo = (await vistaProrroga(token, contrato.id).expect(OK))
        .body as VistaProrroga;
      expect(cuerpo.meses).toBe(12);
      expect(cuerpo.fecha_fin_nueva.slice(0, 10)).toBe(
        fechaISO(sumarMesesUTC(finActual, 12)),
      );
    });

    it('la ventana abarca 90 días antes del vencimiento, ambos extremos inclusive', async () => {
      const hoy = hoyEnBogota();
      const dentro = await prepararContrato({
        inicio: sumarMesesUTC(hoy, -12),
        fin: sumarDiasUTC(hoy, 90),
      });
      await vistaProrroga(dentro.token, dentro.contrato.id).expect(OK);
      const ultimoDia = await prepararContrato({
        inicio: sumarMesesUTC(hoy, -12),
        fin: hoy,
      });
      await vistaProrroga(ultimoDia.token, ultimoDia.contrato.id).expect(OK);
    });

    describe('mismos errores y códigos que el POST', () => {
      async function igualQueElPost(
        token: string,
        id: string,
        meses: string | number | undefined,
        estado: number,
        codigo: string,
      ) {
        const vista = await vistaProrroga(token, id, meses).expect(estado);
        const post = await postProrroga(
          token,
          id,
          meses === undefined ? undefined : { meses: Number(meses) },
        );
        expect(post.status).toBe(estado);
        const vistaError = vista.body as CuerpoError;
        const postError = post.body as CuerpoError;
        expect(vistaError.codigo).toBe(codigo);
        expect(postError.codigo).toBe(codigo);
        expect(vistaError.detalles).toEqual(postError.detalles);
        return vistaError;
      }

      it('PRORROGA_FUERA_DE_VENTANA (a 91 días y con el contrato ya vencido por fecha)', async () => {
        const hoy = hoyEnBogota();
        const lejos = await prepararContrato({
          inicio: sumarMesesUTC(hoy, -12),
          fin: sumarDiasUTC(hoy, 91),
        });
        const error = await igualQueElPost(
          lejos.token,
          lejos.contrato.id,
          undefined,
          CONFLICTO,
          'PRORROGA_FUERA_DE_VENTANA',
        );
        expect(error.detalles).toEqual({
          puede_prorrogarse_desde: fechaISO(sumarDiasUTC(hoy, 1)),
          puede_prorrogarse_hasta: fechaISO(sumarDiasUTC(hoy, 91)),
        });

        const pasado = await prepararContrato({
          inicio: sumarMesesUTC(hoy, -13),
          fin: sumarDiasUTC(hoy, -1),
        });
        await igualQueElPost(
          pasado.token,
          pasado.contrato.id,
          undefined,
          CONFLICTO,
          'PRORROGA_FUERA_DE_VENTANA',
        );
      });

      it('CONTRATO_NO_ACTIVO', async () => {
        const { token, contrato } = await contratoEnVentana();
        await prisma.contrato.update({
          where: { id: contrato.id },
          data: { estado: EstadoContrato.VENCIDO },
        });
        await igualQueElPost(
          token,
          contrato.id,
          undefined,
          CONFLICTO,
          'CONTRATO_NO_ACTIVO',
        );
      });

      it.each(['0', '61', '1.5', 'abc'])(
        'meses inválidos (%s): 400 VALIDACION',
        async (valor) => {
          const { token, contrato } = await contratoEnVentana();
          const vista = await vistaProrroga(token, contrato.id, valor).expect(
            MALA_PETICION,
          );
          expect((vista.body as CuerpoError).codigo).toBe('VALIDACION');
        },
      );
    });

    it('no escribe nada: ni contrato, ni prórroga, ni documento, ni otrosí, ni alerta, ni archivo', async () => {
      const { token, contrato } = await contratoEnVentana();
      const subir = jest.spyOn(almacenamiento, 'subirArchivo');
      const antes = await fotografiaDeLaBase(contrato.id);

      await vistaProrroga(token, contrato.id).expect(OK);
      await vistaProrroga(token, contrato.id, '24').expect(OK);
      await vistaProrroga(token, contrato.id, '99').expect(MALA_PETICION);

      expect(await fotografiaDeLaBase(contrato.id)).toEqual(antes);
      expect(subir).not.toHaveBeenCalled();
    });

    it('equivalencia con el POST: misma entrada, misma fecha de fin nueva y mismos meses', async () => {
      for (const meses of [undefined, 6, 18]) {
        const { token, contrato } = await contratoEnVentana();
        const vista = (
          await vistaProrroga(token, contrato.id, meses).expect(OK)
        ).body as VistaProrroga;
        const post = (
          await postProrroga(
            token,
            contrato.id,
            meses === undefined ? undefined : { meses },
          ).expect(CREADO)
        ).body as {
          prorroga: {
            fecha_fin_anterior: string;
            fecha_fin_nueva: string;
            meses: number;
          };
        };
        expect(vista.fecha_fin_actual).toBe(post.prorroga.fecha_fin_anterior);
        expect(vista.fecha_fin_nueva).toBe(post.prorroga.fecha_fin_nueva);
        expect(vista.meses).toBe(post.prorroga.meses);
      }
    });

    it('contrato ajeno o inexistente: 404; con token de inquilino o sin sesión: 401', async () => {
      const uno = await contratoEnVentana();
      const otro = await contratoEnVentana();
      await vistaProrroga(otro.token, uno.contrato.id).expect(NO_ENCONTRADO);
      await vistaProrroga(uno.token, randomUUID()).expect(NO_ENCONTRADO);

      const inquilino = await autenticarInquilino(
        app,
        uno.codigo,
        'vista-inq-2@correo.com',
      );
      await vistaProrroga(inquilino, uno.contrato.id).expect(NO_AUTORIZADO);
      await request(app.getHttpServer())
        .get(`/contratos/${uno.contrato.id}/prorroga/vista-previa`)
        .expect(NO_AUTORIZADO);
    });
  });
});
