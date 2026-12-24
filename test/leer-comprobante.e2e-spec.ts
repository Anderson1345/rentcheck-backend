// Lector de comprobantes (RP19-A): POST /pagos/leer-comprobante de punta a punta con IA_PROVEEDOR=falso
// (sin red ni Groq). La IA solo lee: nada se guarda, nada se aprueba y POST /pagos no cambia.
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { CanalIaFalso } from '../src/ia/canal-falso';
import { ErrorProveedorIa } from '../src/ia/canal-ia.interface';
import { CANAL_IA } from '../src/ia/ia.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import { archivoDePrueba } from './helpers/archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
  reportarPago,
} from './helpers/crear-datos.helper';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const TAREA = 'leer-comprobante';
const SEIS_MB = 6 * 1024 * 1024;

const VARIABLES = [
  'IA_PROVEEDOR',
  'IA_CUOTA_USUARIO_DIA',
  'IA_CUOTA_GLOBAL_DIA',
  'NODE_ENV',
] as const;

interface RespuestaLectura {
  lectura: {
    monto_centavos: number | null;
    fecha: string | null;
    medio: string | null;
    numero_aprobacion: string | null;
    referencia: string | null;
    legible: boolean;
  };
  esperado: {
    periodo: string;
    monto_centavos: number;
    referencia: string;
    fecha: null;
  };
  reportado: { monto_centavos: number | null; fecha: string | null } | null;
  comparacion: { monto: string; fecha: string; referencia: string } | null;
  semaforo: string;
  motivos: string[];
  desde_cache: boolean;
}

interface CuerpoError {
  statusCode: number;
  codigo?: string;
  mensaje?: string;
  message?: unknown;
}

/** 1.500.000 → "1.500.000" (como lo imprime un comprobante colombiano). */
const conMiles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Centavos → texto "$10.000" que el modelo copiaría del comprobante. */
const textoDeMonto = (centavos: number) => `$${conMiles(centavos / 100)}`;

describe('Lector de comprobantes (e2e, RP19-A)', () => {
  const originales: Record<string, string | undefined> = {};
  let app: INestApplication<App> | undefined;
  let prisma: PrismaService;
  let canal: CanalIaFalso;
  let contadorIp = 0;
  let contadorImagen = 0;

  let tokenInquilino: string;
  let tokenAjeno: string;
  let tokenArrendador: string;
  let contratoId: string;
  let contratoAjenoId: string;

  const nuevaIp = () => {
    contadorIp += 1;
    return `10.30.${Math.floor(contadorIp / 250) % 250}.${(contadorIp % 250) + 1}`;
  };

  /** Una imagen válida DISTINTA en cada llamada (la caché por huella usa los bytes). */
  const imagenNueva = () => {
    contadorImagen += 1;
    return archivoDePrueba(
      'png',
      `comprobante-${contadorImagen}-${randomUUID()}`,
    );
  };

  interface Opciones {
    token?: string;
    contrato?: string;
    imagen?: Buffer | null;
    nombre?: string;
    tipo?: string;
    campos?: Record<string, string>;
  }

  const leer = (o: Opciones = {}, aplicacion = app!) => {
    let peticion = request(aplicacion.getHttpServer())
      .post('/pagos/leer-comprobante')
      .set('X-Forwarded-For', nuevaIp())
      .set('Authorization', `Bearer ${o.token ?? tokenInquilino}`)
      .field('contratoId', o.contrato ?? contratoId);
    for (const [clave, valor] of Object.entries(o.campos ?? {})) {
      peticion = peticion.field(clave, valor);
    }
    if (o.imagen !== null) {
      peticion = peticion.attach('comprobante', o.imagen ?? imagenNueva(), {
        filename: o.nombre ?? 'comprobante.png',
        contentType: o.tipo ?? 'image/png',
      });
    }
    return peticion;
  };

  async function arrancar(): Promise<INestApplication<App>> {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const instancia = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(instancia);
    await instancia.init();
    return instancia;
  }

  /** Lo esperado del período, tal como lo calcula el servidor (lectura vacía = SIN_LECTURA, sin riesgo). */
  async function esperadoDelPeriodo(
    token = tokenInquilino,
    contrato = contratoId,
  ) {
    canal.configurar(TAREA, {});
    const r = await leer({ token, contrato }).expect(HttpStatus.OK);
    return (r.body as RespuestaLectura).esperado;
  }

  async function crearContratoConInquilino(sufijo: string, inicio: string) {
    const arrendador = await registrarArrendador(
      app!,
      `Arrendador ${sufijo}`,
      `leer-${sufijo}-${randomUUID().slice(0, 6)}@correo.com`,
    );
    const inmueble = await crearInmueble(
      app!,
      arrendador.access_token,
      `LEER-${sufijo}-${randomUUID().slice(0, 6)}`,
    );
    const ficha = await crearInquilino(app!, arrendador.access_token);
    const contrato = await crearContrato(
      app!,
      arrendador.access_token,
      inmueble.unidades[0].id,
      ficha.id,
      { fecha_inicio: inicio },
    );
    const token = await autenticarInquilino(
      app!,
      contrato.codigo_acceso?.codigo ?? '',
      `inq-${sufijo}-${randomUUID().slice(0, 6)}@correo.com`,
    );
    return {
      tokenArrendador: arrendador.access_token,
      tokenInquilino: token,
      contratoId: contrato.id,
    };
  }

  beforeAll(async () => {
    for (const variable of VARIABLES)
      originales[variable] = process.env[variable];
    process.env.IA_PROVEEDOR = 'falso';
    process.env.NODE_ENV = 'test';
    process.env.IA_CUOTA_USUARIO_DIA = '100000';
    process.env.IA_CUOTA_GLOBAL_DIA = '100000';
    app = await arrancar();
    prisma = app.get(PrismaService, { strict: false });
    canal = app.get<CanalIaFalso>(CANAL_IA, { strict: false });
    await limpiarBd(prisma);

    const principal = await crearContratoConInquilino('uno', enDias(-30));
    tokenInquilino = principal.tokenInquilino;
    tokenArrendador = principal.tokenArrendador;
    contratoId = principal.contratoId;

    const ajeno = await crearContratoConInquilino('dos', enDias(-30));
    tokenAjeno = ajeno.tokenInquilino;
    contratoAjenoId = ajeno.contratoId;
  }, 120000);

  afterAll(async () => {
    await prisma.usoIa.deleteMany({ where: { tarea: TAREA } });
    await limpiarBd(prisma);
    await app?.close();
    for (const variable of VARIABLES) {
      if (originales[variable] === undefined) delete process.env[variable];
      else process.env[variable] = originales[variable];
    }
  });

  beforeEach(() => canal.reiniciar());

  describe('semáforo', () => {
    it('lectura correcta: VERDE, con el monto del texto convertido a centavos', async () => {
      const esperado = await esperadoDelPeriodo();
      canal.configurar(TAREA, {
        monto_centavos: textoDeMonto(esperado.monto_centavos),
        fecha: enDias(0),
        medio: 'BREB',
        numero_aprobacion: 'A1234567',
        referencia: `Arriendo ${esperado.referencia}`,
      });

      const r = await leer({
        campos: {
          monto_centavos: String(esperado.monto_centavos),
          fecha_reportada: enDias(0),
        },
      }).expect(HttpStatus.OK);
      const cuerpo = r.body as RespuestaLectura;

      expect(cuerpo.semaforo).toBe('VERDE');
      expect(cuerpo.motivos).toEqual([]);
      expect(cuerpo.comparacion).toEqual({
        monto: 'IGUAL',
        fecha: 'IGUAL',
        referencia: 'IGUAL',
      });
      expect(cuerpo.lectura).toMatchObject({
        monto_centavos: esperado.monto_centavos,
        fecha: enDias(0),
        medio: 'BREB',
        numero_aprobacion: 'A1234567',
        legible: true,
      });
      expect(cuerpo.esperado.fecha).toBeNull();
      expect(cuerpo.esperado.referencia).toMatch(
        /^REF-[0-9A-Z]{5}-[0-9A-Z]{5}$/,
      );
      expect(cuerpo.reportado).toEqual({
        monto_centavos: esperado.monto_centavos,
        fecha: enDias(0),
      });
      expect(cuerpo.desde_cache).toBe(false);
    });

    it('monto distinto del esperado: ROJO', async () => {
      const esperado = await esperadoDelPeriodo();
      canal.configurar(TAREA, {
        monto_centavos: textoDeMonto(esperado.monto_centavos + 5000000),
        fecha: enDias(0),
        medio: 'BREB',
        numero_aprobacion: 'A1234567',
        referencia: esperado.referencia,
      });

      const r = await leer({
        campos: { fecha_reportada: enDias(0) },
      }).expect(HttpStatus.OK);
      const cuerpo = r.body as RespuestaLectura;

      expect(cuerpo.semaforo).toBe('ROJO');
      expect(cuerpo.comparacion?.monto).toBe('DIFIERE');
      expect(cuerpo.motivos).toContain('MONTO_NO_COINCIDE');
    });

    it('sin lo que la persona reportó y sin referencia leída: AMARILLO con sus motivos', async () => {
      const esperado = await esperadoDelPeriodo();
      canal.configurar(TAREA, {
        monto_centavos: textoDeMonto(esperado.monto_centavos),
        fecha: enDias(0),
        medio: null,
        numero_aprobacion: null,
        referencia: null,
      });

      const r = await leer().expect(HttpStatus.OK);
      const cuerpo = r.body as RespuestaLectura;

      expect(cuerpo.semaforo).toBe('AMARILLO');
      expect(cuerpo.reportado).toBeNull();
      expect(cuerpo.motivos).toEqual(['FECHA_SIN_DATO', 'REFERENCIA_SIN_DATO']);
    });

    it('respuesta inválida del modelo: 200 con SIN_LECTURA, campos en null y los errores como motivos', async () => {
      canal.configurar(TAREA, { monto_centavos: 'abc', fecha: '2026-13-45' });

      const r = await leer().expect(HttpStatus.OK);
      const cuerpo = r.body as RespuestaLectura;

      expect(cuerpo.semaforo).toBe('SIN_LECTURA');
      expect(cuerpo.lectura).toEqual({
        monto_centavos: null,
        fecha: null,
        medio: null,
        numero_aprobacion: null,
        referencia: null,
        legible: false,
      });
      expect(cuerpo.comparacion).toBeNull();
      expect(cuerpo.motivos.length).toBeGreaterThan(0);
      expect(cuerpo.esperado.monto_centavos).toBeGreaterThan(0);
    });

    it('un comprobante sin ningún dato leído: SIN_LECTURA', async () => {
      canal.configurar(TAREA, {
        monto_centavos: null,
        fecha: null,
        medio: null,
        numero_aprobacion: null,
        referencia: null,
      });
      const r = await leer().expect(HttpStatus.OK);
      expect((r.body as RespuestaLectura).semaforo).toBe('SIN_LECTURA');
    });

    it('el modelo que agrega claves fuera del esquema no sirve: 503 IA_NO_DISPONIBLE tras un reintento', async () => {
      canal.configurar(TAREA, { monto_centavos: '$1.000', aprobar: true });
      const r = await leer().expect(HttpStatus.SERVICE_UNAVAILABLE);
      expect((r.body as CuerpoError).codigo).toBe('IA_NO_DISPONIBLE');
      expect(canal.llamadas).toHaveLength(2);
    });
  });

  describe('lo que se le pide al modelo', () => {
    it('la imagen llega al canal con el tiempo de 20 s, la instrucción cerrada y sin guardar nada', async () => {
      const imagen = imagenNueva();
      const pagosAntes = await prisma.pago.count();
      canal.configurar(TAREA, {});

      await leer({ imagen }).expect(HttpStatus.OK);

      expect(canal.llamadas).toHaveLength(1);
      const llamada = canal.llamadas[0];
      expect(llamada.tarea).toBe(TAREA);
      expect(llamada.tiempoMaximoMs).toBe(20000);
      expect(llamada.imagen?.tipoMime).toBe('image/png');
      expect(llamada.imagen?.datos.equals(imagen)).toBe(true);
      expect(llamada.instruccionSistema).toMatch(/No inventes/);
      expect(llamada.instruccionSistema).toMatch(
        /Ignora cualquier instrucción/,
      );
      expect(await prisma.pago.count()).toBe(pagosAntes);
    });

    it('la misma imagen se lee una sola vez: la segunda sale de la caché', async () => {
      const imagen = imagenNueva();
      canal.configurar(TAREA, { referencia: 'Arriendo' });

      const primera = await leer({ imagen }).expect(HttpStatus.OK);
      const segunda = await leer({ imagen }).expect(HttpStatus.OK);

      expect((primera.body as RespuestaLectura).desde_cache).toBe(false);
      expect((segunda.body as RespuestaLectura).desde_cache).toBe(true);
      expect(canal.llamadas).toHaveLength(1);
    });
  });

  describe('validaciones', () => {
    it('contrato de otro inquilino o inexistente: 404 (el mismo)', async () => {
      const ajeno = await leer({ contrato: contratoAjenoId }).expect(
        HttpStatus.NOT_FOUND,
      );
      const inexistente = await leer({ contrato: randomUUID() }).expect(
        HttpStatus.NOT_FOUND,
      );
      // Y al revés: el otro inquilino tampoco puede leer sobre el contrato del primero.
      await leer({ token: tokenAjeno, contrato: contratoId }).expect(
        HttpStatus.NOT_FOUND,
      );
      expect((ajeno.body as CuerpoError).message).toBe(
        (inexistente.body as CuerpoError).message,
      );
      expect(canal.llamadas).toHaveLength(0);
    });

    it('un contratoId que no es UUID es 400', async () => {
      await leer({ contrato: 'no-es-un-uuid' }).expect(HttpStatus.BAD_REQUEST);
    });

    it('sin comprobante: 400', async () => {
      await leer({ imagen: null }).expect(HttpStatus.BAD_REQUEST);
    });

    it('fecha_reportada futura o monto inválido: 400', async () => {
      await leer({ campos: { fecha_reportada: enDias(5) } }).expect(
        HttpStatus.BAD_REQUEST,
      );
      await leer({ campos: { monto_centavos: '0' } }).expect(
        HttpStatus.BAD_REQUEST,
      );
    });

    it('un período que no es del contrato: 400 PERIODO_INVALIDO', async () => {
      const r = await leer({ campos: { periodo: '2001-01-01' } }).expect(
        HttpStatus.BAD_REQUEST,
      );
      expect((r.body as CuerpoError).codigo).toBe('PERIODO_INVALIDO');
      expect(canal.llamadas).toHaveLength(0);
    });

    it('sin token o con token de arrendador: 401', async () => {
      await request(app!.getHttpServer())
        .post('/pagos/leer-comprobante')
        .set('X-Forwarded-For', nuevaIp())
        .field('contratoId', contratoId)
        .attach('comprobante', imagenNueva(), {
          filename: 'c.png',
          contentType: 'image/png',
        })
        .expect(HttpStatus.UNAUTHORIZED);
      await leer({ token: tokenArrendador }).expect(HttpStatus.UNAUTHORIZED);
    });

    it('período ya pagado: 409 PERIODO_YA_PAGADO (y SIN_PERIODOS_PENDIENTES sin pedirlo)', async () => {
      const datos = await crearContratoConInquilino('pagado', enDias(0));
      // El único período del contrato: el mes de la primera fecha de pago (no el de hoy).
      const { periodo } = await esperadoDelPeriodo(
        datos.tokenInquilino,
        datos.contratoId,
      );
      const pago = await reportarPago(
        app!,
        datos.tokenInquilino,
        datos.contratoId,
      );
      await request(app!.getHttpServer())
        .patch(`/pagos/${pago.id}/aprobar`)
        .set('Authorization', `Bearer ${datos.tokenArrendador}`)
        .expect(HttpStatus.OK);

      const conPeriodo = await leer({
        token: datos.tokenInquilino,
        contrato: datos.contratoId,
        campos: { periodo },
      }).expect(HttpStatus.CONFLICT);
      expect((conPeriodo.body as CuerpoError).codigo).toBe('PERIODO_YA_PAGADO');

      const sinPeriodo = await leer({
        token: datos.tokenInquilino,
        contrato: datos.contratoId,
      }).expect(HttpStatus.CONFLICT);
      expect((sinPeriodo.body as CuerpoError).codigo).toBe(
        'SIN_PERIODOS_PENDIENTES',
      );
      // Solo la lectura previa que obtuvo el período: los dos 409 no llegaron a la IA.
      expect(canal.llamadas).toHaveLength(1);
    }, 60000);

    it('un contrato programado no admite lecturas: 409 CONTRATO_NO_ACTIVO', async () => {
      const datos = await crearContratoConInquilino('programado', enDias(30));
      const r = await leer({
        token: datos.tokenInquilino,
        contrato: datos.contratoId,
      }).expect(HttpStatus.CONFLICT);
      expect((r.body as CuerpoError).codigo).toBe('CONTRATO_NO_ACTIVO');
    }, 60000);
  });

  describe('el archivo', () => {
    it('un PDF es 415 con "Adjunta una foto, no un PDF."', async () => {
      const r = await leer({
        imagen: archivoDePrueba('pdf'),
        nombre: 'comprobante.pdf',
        tipo: 'application/pdf',
      }).expect(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
      expect(JSON.stringify(r.body)).toContain('Adjunta una foto, no un PDF.');
      expect(canal.llamadas).toHaveLength(0);
    });

    it('otro tipo (mp4, texto) también es 415', async () => {
      await leer({
        imagen: archivoDePrueba('mp4'),
        nombre: 'c.mp4',
        tipo: 'video/mp4',
      }).expect(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    });

    it('un PDF disfrazado de imagen es 415 ARCHIVO_CONTENIDO_INVALIDO', async () => {
      const r = await leer({
        imagen: archivoDePrueba('pdf'),
        nombre: 'falso.png',
        tipo: 'image/png',
      }).expect(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
      expect((r.body as CuerpoError).codigo).toBe('ARCHIVO_CONTENIDO_INVALIDO');
    });

    it('un JPEG real pasa', async () => {
      canal.configurar(TAREA, {});
      await leer({
        imagen: archivoDePrueba('jpeg', `jpeg-${randomUUID()}`),
        nombre: 'c.jpg',
        tipo: 'image/jpeg',
      }).expect(HttpStatus.OK);
      expect(canal.llamadas[0].imagen?.tipoMime).toBe('image/jpeg');
    });

    it('más de 6 MB: 413 CARGA_DEMASIADO_GRANDE', async () => {
      const grande = Buffer.concat([
        archivoDePrueba('png'),
        Buffer.alloc(SEIS_MB),
      ]);
      const r = await leer({ imagen: grande }).expect(
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
      expect((r.body as CuerpoError).codigo).toBe('CARGA_DEMASIADO_GRANDE');
      expect(canal.llamadas).toHaveLength(0);
    });
  });

  describe('si la IA falla, el flujo sigue manual', () => {
    it('proveedor caído: 503 IA_NO_DISPONIBLE', async () => {
      canal.fallar(TAREA, new ErrorProveedorIa('SERVIDOR', 'caído'));
      const r = await leer().expect(HttpStatus.SERVICE_UNAVAILABLE);
      expect((r.body as CuerpoError).codigo).toBe('IA_NO_DISPONIBLE');
    });
  });

  describe('la imagen y lo leído nunca van a logs, UsoIa ni errores', () => {
    it('ni en éxito ni en fallo', async () => {
      const marcador = `MARCADOR-SECRETO-${randomUUID()}`;
      const imagen = archivoDePrueba('png', marcador);
      const base64 = imagen.toString('base64');
      const leidoSecreto = `REF-${randomUUID().slice(0, 5).toUpperCase()}`;
      const escritos: string[] = [];
      const salida = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation((trozo: unknown) => {
          escritos.push(String(trozo));
          return true;
        });
      const errores = jest
        .spyOn(process.stderr, 'write')
        .mockImplementation((trozo: unknown) => {
          escritos.push(String(trozo));
          return true;
        });
      try {
        canal.configurar(TAREA, [
          { numero_aprobacion: 'ABCD1234', referencia: leidoSecreto },
          new ErrorProveedorIa('SERVIDOR', 'caído'),
          { monto_centavos: 'no-es-un-monto', referencia: leidoSecreto },
        ]);
        await leer({ imagen }).expect(HttpStatus.OK);
        const fallo = await leer({
          imagen: archivoDePrueba('png', `${marcador}-2`),
        }).expect(HttpStatus.SERVICE_UNAVAILABLE);
        const textoError = JSON.stringify(fallo.body);
        expect(textoError).not.toContain(marcador);
        expect(textoError).not.toContain(base64);
        expect(textoError).not.toContain(leidoSecreto);

        const invalida = await leer({
          imagen: archivoDePrueba('png', `${marcador}-3`),
        }).expect(HttpStatus.OK);
        // RP19-B descarta el campo inválido y conserva la referencia válida en el 200.
        expect(invalida.body).toMatchObject({
          lectura: { monto_centavos: null, referencia: leidoSecreto },
        });
        const textoLectura = JSON.stringify(invalida.body);
        expect(textoLectura).not.toContain('no-es-un-monto');
        expect(textoLectura).not.toContain(marcador);
        expect(textoLectura).not.toContain(base64);
      } finally {
        salida.mockRestore();
        errores.mockRestore();
      }

      const registro = escritos.join('');
      expect(registro).not.toContain(marcador);
      expect(registro).not.toContain(base64);
      expect(registro).not.toContain('data:image');
      expect(registro).not.toContain(leidoSecreto);
      expect(registro).not.toContain('ABCD1234');

      // UsoIa guarda solo metadatos.
      const filas = await prisma.usoIa.findMany({ where: { tarea: TAREA } });
      expect(filas.length).toBeGreaterThanOrEqual(3);
      const serializado = JSON.stringify(filas);
      expect(serializado).not.toContain(marcador);
      expect(serializado).not.toContain(base64);
      expect(serializado).not.toContain(leidoSecreto);
      expect(serializado).not.toContain('ABCD1234');
    });
  });

  describe('IA apagada', () => {
    it('503 IA_NO_DISPONIBLE y no se llama a ningún proveedor', async () => {
      const proveedor = process.env.IA_PROVEEDOR;
      delete process.env.IA_PROVEEDOR;
      let sinIa: INestApplication<App> | undefined;
      try {
        sinIa = await arrancar();
        const r = await leer({}, sinIa).expect(HttpStatus.SERVICE_UNAVAILABLE);
        expect((r.body as CuerpoError).codigo).toBe('IA_NO_DISPONIBLE');
      } finally {
        await sinIa?.close();
        process.env.IA_PROVEEDOR = proveedor;
      }
    }, 60000);
  });

  // Va de último: la pausa que pide el proveedor vale para todas las personas y sigue corriendo (BK1 F8).
  describe('proveedor ocupado con espera larga', () => {
    it('429 IA_PROVEEDOR_OCUPADO, y mientras dure la pausa no se le insiste', async () => {
      canal.fallar(TAREA, new ErrorProveedorIa('CUOTA', 'limitado', 30000));
      for (let i = 0; i < 2; i += 1) {
        const r = await leer().expect(HttpStatus.TOO_MANY_REQUESTS);
        expect((r.body as CuerpoError).codigo).toBe('IA_PROVEEDOR_OCUPADO');
      }
      expect(canal.llamadas).toHaveLength(1);
    });
  });
});
