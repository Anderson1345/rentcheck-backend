import { HttpException, HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { IsInt, IsString } from 'class-validator';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { hoyEnBogota, inicioDelDiaBogota } from '../src/common/hoy-bogota.util';
import { CanalIaFalso } from '../src/ia/canal-falso';
import { FILTRO_INTENTOS_QUE_CUENTAN } from '../src/ia/ia-uso.service';
import { CANAL_IA } from '../src/ia/ia.constants';
import { IaService } from '../src/ia/ia.service';
import { PrismaService } from '../src/prisma/prisma.service';

const OK: number = HttpStatus.OK;

class Datos {
  @IsString()
  nombre!: string;

  @IsInt()
  monto!: number;
}

const VARIABLES = [
  'IA_PROVEEDOR',
  'GROQ_API_KEY',
  'GEMINI_API_KEY',
  'IA_MODELO_TEXTO',
  'IA_MODELO_VISION',
  'IA_TIEMPO_MAXIMO_MS',
  'IA_CUOTA_USUARIO_DIA',
  'IA_CUOTA_GLOBAL_DIA',
  'NODE_ENV',
] as const;

describe('Módulo de IA (e2e)', () => {
  const originales: Record<string, string | undefined> = {};
  const prefijoTarea = `e2e-ia-${randomUUID().slice(0, 8)}`;
  let prisma: PrismaService;
  let app: INestApplication<App> | undefined;

  const arrancar = (): Promise<TestingModule> =>
    Test.createTestingModule({ imports: [AppModule] }).compile();

  async function crearApp() {
    const modulo = await arrancar();
    const instancia = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(instancia);
    await instancia.init();
    app = instancia;
    return instancia;
  }

  const capacidades = (a: INestApplication<App>) =>
    request(a.getHttpServer()).get('/auth/capacidades').expect(OK);

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      providers: [PrismaService],
    }).compile();
    prisma = modulo.get(PrismaService);
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.usoIa.deleteMany({
      where: { tarea: { startsWith: prefijoTarea } },
    });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    for (const variable of VARIABLES) {
      originales[variable] = process.env[variable];
      if (variable !== 'NODE_ENV') delete process.env[variable];
    }
  });

  afterEach(async () => {
    if (app) await app.close();
    app = undefined;
    jest.restoreAllMocks();
    for (const variable of VARIABLES) {
      if (originales[variable] === undefined) delete process.env[variable];
      else process.env[variable] = originales[variable];
    }
  });

  describe('apagada (valor por defecto)', () => {
    it('arranca y GET /auth/capacidades trae ia.activa=false sin cambiar los campos de siempre', async () => {
      const a = await crearApp();
      const r = await capacidades(a);
      expect(r.body).toMatchObject({
        verificacion_correo: expect.any(Boolean) as boolean,
        recuperacion_contrasena: expect.any(Boolean) as boolean,
        ia: { activa: false },
      });
      expect(Object.keys((r.body as { ia: object }).ia)).toEqual(['activa']);
    });

    it('IaService no está disponible y responde 503 IA_NO_DISPONIBLE sin escribir en UsoIa', async () => {
      const a = await crearApp();
      const ia = a.get(IaService);
      expect(ia.disponible()).toBe(false);
      const tarea = `${prefijoTarea}-apagada`;
      let fallo: HttpException | undefined;
      try {
        await ia.generarJson({
          tarea,
          usuarioId: randomUUID(),
          instruccionSistema: 'x',
          texto: 'x',
          esquema: Datos,
        });
      } catch (e) {
        fallo = e as HttpException;
      }
      expect(fallo?.getStatus()).toBe(503);
      expect(fallo?.getResponse()).toMatchObject({
        codigo: 'IA_NO_DISPONIBLE',
      });
      expect(await prisma.usoIa.count({ where: { tarea } })).toBe(0);
    });

    it('no hay ningún endpoint público de IA', async () => {
      const a = await crearApp();
      for (const ruta of ['/ia', '/ia/generar', '/pagos/leer-comprobante']) {
        const r = await request(a.getHttpServer()).post(ruta).send({});
        expect([401, 404]).toContain(r.status);
      }
    });
  });

  describe('con el canal falso', () => {
    beforeEach(() => {
      process.env.IA_PROVEEDOR = 'falso';
      process.env.NODE_ENV = 'test';
      process.env.IA_CUOTA_GLOBAL_DIA = '100000';
    });

    it('GET /auth/capacidades trae ia.activa=true', async () => {
      const a = await crearApp();
      const r = await capacidades(a);
      expect((r.body as { ia: { activa: boolean } }).ia.activa).toBe(true);
    });

    it('responde sin red y UsoIa guarda SOLO metadatos (ni el texto, ni la imagen, ni la respuesta)', async () => {
      const fetchEspiado = jest.spyOn(globalThis, 'fetch');
      const a = await crearApp();
      const ia = a.get(IaService);
      const canal = a.get<CanalIaFalso>(CANAL_IA);
      const tarea = `${prefijoTarea}-metadatos`;
      const usuarioId = randomUUID();
      const TEXTO = 'TEXTO-PRIVADO-E2E-7731';
      const RESPUESTA = 'RESPUESTA-PRIVADA-E2E-9042';
      const imagen = {
        datos: Buffer.from('BYTES-IMAGEN-E2E-5518'),
        tipoMime: 'image/png',
      };
      canal.configurar(tarea, { nombre: RESPUESTA, monto: 10 });

      const r1 = await ia.generarJson({
        tarea,
        usuarioId,
        instruccionSistema: 'Extrae.',
        texto: TEXTO,
        imagen,
        esquema: Datos,
      });
      const r2 = await ia.generarJson({
        tarea,
        usuarioId,
        instruccionSistema: 'Extrae.',
        texto: TEXTO,
        imagen,
        esquema: Datos,
      });
      expect(r1).toMatchObject({ desdeCache: false, proveedor: 'falso' });
      expect(r2.desdeCache).toBe(true);
      expect(fetchEspiado).not.toHaveBeenCalled();

      const filas = await prisma.usoIa.findMany({
        where: { tarea },
        orderBy: { creado_en: 'asc' },
      });
      expect(filas.map((f) => f.resultado)).toEqual(['OK', 'CACHE']);
      expect(filas[0]).toMatchObject({
        usuario_id: usuarioId,
        tarea,
        proveedor: 'falso',
      });
      expect(filas[0].duracion_ms).toBeGreaterThanOrEqual(0);
      expect(Object.keys(filas[0]).sort()).toEqual(
        [
          'creado_en',
          'duracion_ms',
          'id',
          'modelo',
          'proveedor',
          'resultado',
          'tarea',
          'tokens_entrada',
          'tokens_salida',
          'usuario_id',
        ].sort(),
      );
      const volcado = JSON.stringify(filas);
      for (const secreto of [
        TEXTO,
        RESPUESTA,
        'BYTES-IMAGEN-E2E-5518',
        imagen.datos.toString('base64'),
      ]) {
        expect(volcado).not.toContain(secreto);
      }
    });

    it('cuota por usuario: al agotarse, 429 IA_CUOTA_AGOTADA sin llamar al proveedor y con un registro CUOTA', async () => {
      process.env.IA_CUOTA_USUARIO_DIA = '2';
      const a = await crearApp();
      const ia = a.get(IaService);
      const canal = a.get<CanalIaFalso>(CANAL_IA);
      const tarea = `${prefijoTarea}-cuota-usuario`;
      const usuarioId = randomUUID();
      canal.configurar(tarea, { nombre: 'x', monto: 1 });
      const llamar = (texto: string) =>
        ia.generarJson({
          tarea,
          usuarioId,
          instruccionSistema: 'x',
          texto,
          esquema: Datos,
        });
      await llamar('a');
      await llamar('b');
      let fallo: HttpException | undefined;
      try {
        await llamar('c');
      } catch (e) {
        fallo = e as HttpException;
      }
      expect(fallo?.getStatus()).toBe(429);
      expect(fallo?.getResponse()).toMatchObject({
        codigo: 'IA_CUOTA_AGOTADA',
      });
      expect(canal.llamadas).toHaveLength(2);
      const resultados = (
        await prisma.usoIa.findMany({
          where: { tarea },
          orderBy: { creado_en: 'asc' },
        })
      ).map((f) => f.resultado);
      expect(resultados).toEqual(['OK', 'OK', 'CUOTA']);
    });

    it('cuota global: cuenta lo gastado hoy por todos (consulta real a la base)', async () => {
      const desde = inicioDelDiaBogota(hoyEnBogota());
      const hasta = new Date(desde.getTime() + 24 * 60 * 60 * 1000);
      const gastadosHoy = await prisma.usoIa.count({
        where: {
          // Solo el día de hoy, como el servicio: una fila con fecha posterior no cuenta.
          creado_en: { gte: desde, lt: hasta },
          // El mismo criterio que usa la cuota (RP10-A): intentos que el proveedor respondió.
          OR: FILTRO_INTENTOS_QUE_CUENTAN.map((condicion) => ({
            ...condicion,
          })),
        },
      });
      process.env.IA_CUOTA_GLOBAL_DIA = String(gastadosHoy + 1);
      const a = await crearApp();
      const ia = a.get(IaService);
      const canal = a.get<CanalIaFalso>(CANAL_IA);
      const tarea = `${prefijoTarea}-cuota-global`;
      canal.configurar(tarea, { nombre: 'x', monto: 1 });
      const llamar = (usuarioId: string, texto: string) =>
        ia.generarJson({
          tarea,
          usuarioId,
          instruccionSistema: 'x',
          texto,
          esquema: Datos,
        });
      await llamar(randomUUID(), 'a');
      await expect(llamar(randomUUID(), 'b')).rejects.toMatchObject({
        response: { codigo: 'IA_CUOTA_AGOTADA' },
      });
      expect(canal.llamadas).toHaveLength(1);
    });
  });

  describe('configuración inválida: la app se niega a arrancar (sin imprimir claves)', () => {
    it('proveedor desconocido', async () => {
      process.env.IA_PROVEEDOR = 'openai';
      await expect(arrancar()).rejects.toThrow(/IA_PROVEEDOR/);
    });

    it('groq sin GROQ_API_KEY y gemini sin GEMINI_API_KEY', async () => {
      process.env.IA_PROVEEDOR = 'groq';
      process.env.GEMINI_API_KEY = 'AIza_clave_que_no_debe_salir';
      await expect(arrancar()).rejects.toThrow(/GROQ_API_KEY/);
      process.env.IA_PROVEEDOR = 'gemini';
      delete process.env.GEMINI_API_KEY;
      process.env.GROQ_API_KEY = 'gsk_clave_que_no_debe_salir';
      await expect(arrancar()).rejects.toThrow(/GEMINI_API_KEY/);
      await arrancar().catch((e: unknown) => {
        expect(String(e)).not.toContain('gsk_clave_que_no_debe_salir');
      });
    });

    it('falso no se permite en producción', async () => {
      process.env.IA_PROVEEDOR = 'falso';
      process.env.NODE_ENV = 'production';
      await expect(arrancar()).rejects.toThrow(/falso.*producci/i);
    });

    it('con groq y una clave arranca y reporta la IA como activa (sin llamar a Groq)', async () => {
      const fetchEspiado = jest.spyOn(globalThis, 'fetch');
      process.env.IA_PROVEEDOR = 'groq';
      process.env.GROQ_API_KEY = 'gsk_clave_de_prueba';
      const a = await crearApp();
      const r = await capacidades(a);
      expect((r.body as { ia: { activa: boolean } }).ia.activa).toBe(true);
      expect(fetchEspiado).not.toHaveBeenCalled();
    });
  });
});
