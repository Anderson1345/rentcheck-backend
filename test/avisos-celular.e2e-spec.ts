import { INestApplication } from '@nestjs/common';
import { Prisma, TipoAlerta, UrgenciaMantenimiento } from '@prisma/client';
import { randomBytes } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { FalloPush } from '../src/push/canal-push.interface';
import { DespachoService } from '../src/push/despacho.service';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { CanalPushFalso } from './helpers/canal-push-falso';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
/** Una hora de Bogotá del día de hoy (UTC-5 todo el año). */
const aLas = (hora: number, minuto = 0) =>
  new Date(
    Date.parse(`${enDias(0)}T00:00:00Z`) + (hora + 5) * HORA + minuto * MINUTO,
  );
const TARDE = aLas(15);
const antesDe = (momento: Date, ms: number) => new Date(momento.getTime() - ms);

let n = 0;
const codigoNuevo = () =>
  `ExponentPushToken[${randomBytes(11).toString('hex')}]`;
const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;

describe('Avisos al celular (BK1 F7)', () => {
  const canal = new CanalPushFalso();
  let entorno: AppDePrueba;
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let despacho: DespachoService;
  let e: Escenario;
  let secreto: string;

  beforeAll(async () => {
    secreto = randomBytes(16).toString('hex');
    process.env.TAREAS_SECRET = secreto;
    entorno = await levantarApp({ push: canal });
    ({ app, prisma } = entorno);
    despacho = app.get(DespachoService);
  });
  afterAll(async () => {
    delete process.env.TAREAS_SECRET;
    await entorno.cerrar();
  });
  beforeEach(async () => {
    // Cada prueba parte sin dispositivos ni alertas de las otras.
    await vaciar();
    await prisma.dispositivoPush.deleteMany();
    e = await Escenario.crear(app);
  });

  /** Sin alertas ni envíos: vincular un contrato también crea la suya. */
  const vaciar = async () => {
    await despacho.enReposo();
    await prisma.envioPush.deleteMany();
    await prisma.alerta.deleteMany();
    canal.olvidar();
  };
  const registrar = (token: string, codigo: string) =>
    e.post('/avisos/dispositivos', { codigo }, token);
  /** Un celular registrado, como si llevara días en la cuenta. */
  const celular = async (
    token = e.token,
    desde = antesDe(TARDE, 72 * HORA),
  ) => {
    const codigo = codigoNuevo();
    await registrar(token, codigo).expect(200);
    // Registrar también despacha, y con la hora de verdad: que termine antes de crear alertas.
    await despacho.enReposo();
    await prisma.dispositivoPush.update({
      where: { codigo },
      data: { registrado_en: desde },
    });
    return codigo;
  };
  const alerta = async (
    tipo: TipoAlerta,
    datos: Partial<Prisma.AlertaUncheckedCreateInput> = {},
  ) =>
    (
      await prisma.alerta.create({
        data: {
          arrendador_id: datos.inquilino_id ? undefined : e.arrendadorId,
          tipo,
          mensaje: 'Fermin Zubizarreta pagó $ 1.200.000 en la Calle 5 # 4-32',
          creado_en: antesDe(TARDE, HORA),
          ...datos,
        },
      })
    ).id;
  const arreglo = async (urgencia: UrgenciaMantenimiento, v: Vinculado) => {
    const { unidad_id, inquilino_id } = await prisma.contrato.findUniqueOrThrow(
      { where: { id: v.id } },
    );
    n += 1;
    return (
      await prisma.solicitudMantenimiento.create({
        data: {
          arrendador_id: e.arrendadorId,
          inquilino_id,
          unidad_id,
          descripcion: `Gotera ${n}`,
          urgencia,
          estado: 'PENDIENTE',
        },
      })
    ).id;
  };
  const recibidas = () => canal.enviados.map(({ alerta_id }) => alerta_id);

  describe('Dispositivos', () => {
    it('registrar dos veces es lo mismo y no reinicia desde cuándo recibe', async () => {
      const codigo = await celular();
      const antes = await prisma.dispositivoPush.findUniqueOrThrow({
        where: { codigo },
      });
      await registrar(e.token, codigo).expect(200);
      const filas = await prisma.dispositivoPush.findMany({
        where: { codigo },
      });
      expect(filas).toEqual([antes]);
      await registrar(e.token, 'no-es-un-codigo').expect(400);
      await request(app.getHttpServer())
        .post('/avisos/dispositivos')
        .send({ codigo })
        .expect(401);
    });

    it('si el celular entra con otra cuenta pasa a esa, y la anterior deja de recibir', async () => {
      const v = await e.vinculado();
      const codigo = await celular();
      const { inquilino_id } = await prisma.contrato.findUniqueOrThrow({
        where: { id: v.id },
      });
      await registrar(v.inquilino, codigo).expect(200);
      expect(
        await prisma.dispositivoPush.findUniqueOrThrow({ where: { codigo } }),
      ).toMatchObject({ arrendador_id: null, inquilino_id });
      await vaciar();
      await alerta('INQUILINO_EN_MORA');
      await despacho.despachar(TARDE);
      expect(canal.enviados).toEqual([]);
    });

    it('quitarlo al salir: solo el propio, y responde lo mismo si no existe', async () => {
      const codigo = await celular();
      const otra = await Escenario.crear(app, 'Otra Persona');
      const quitar = (token: string, cual = codigo) =>
        e.post('/avisos/dispositivos/quitar', { codigo: cual }, token);
      const ajeno = await quitar(otra.token).expect(200);
      const inventado = await quitar(otra.token, codigoNuevo()).expect(200);
      expect(ajeno.body).toEqual(inventado.body);
      expect(await prisma.dispositivoPush.count({ where: { codigo } })).toBe(1);
      await quitar(e.token).expect(200);
      expect(await prisma.dispositivoPush.count({ where: { codigo } })).toBe(0);
    });

    it('cerrar las sesiones o la cuenta quita sus celulares', async () => {
      const v = await e.vinculado();
      await celular(v.inquilino);
      await celular(e.token);
      const { access_token } = (
        await e.post('/cuenta/cerrar-sesiones', {}, v.inquilino).expect(200)
      ).body as { access_token: string };
      expect(
        await prisma.dispositivoPush.count({
          where: { inquilino_id: { not: null } },
        }),
      ).toBe(0);

      const codigo = await celular(access_token);
      await e
        .patch(
          '/avisos/preferencias',
          { preferencias: [{ grupo: 'ARREGLOS', activo: false }] },
          access_token,
        )
        .expect(200);
      const { inquilino_id } = await prisma.contrato.findUniqueOrThrow({
        where: { id: v.id },
      });
      await vaciar();
      await alerta('PAGO_APROBADO', { inquilino_id });
      await despacho.despachar(TARDE);
      expect(canal.enviados).toMatchObject([{ para: codigo }]);
      await e
        .post(
          '/cuenta/baja',
          { contrasena: 'clave1234', entiendo: true },
          access_token,
        )
        .expect(200);
      expect(
        await prisma.dispositivoPush.count({ where: { inquilino_id } }),
      ).toBe(0);
      expect(
        await prisma.preferenciaAviso.count({ where: { inquilino_id } }),
      ).toBe(0);
      // El de quien arrienda sigue.
      expect(await prisma.dispositivoPush.count()).toBe(1);
    });
  });

  describe('Preferencias', () => {
    it('cada rol ve sus grupos, todos encendidos; apagar uno solo apaga ese', async () => {
      const v = await e.vinculado();
      const ver = async (token: string) =>
        (await e.get('/avisos/preferencias', token).expect(200)).body as object;
      expect(await ver(e.token)).toEqual({
        disponible: true,
        preferencias: [
          { grupo: 'PAGOS', activo: true },
          { grupo: 'URGENTE', activo: true },
          { grupo: 'VENCIMIENTOS', activo: true },
          { grupo: 'MENSAJES', activo: true },
        ],
      });
      expect(await ver(v.inquilino)).toMatchObject({
        preferencias: [
          { grupo: 'PAGOS' },
          { grupo: 'ARREGLOS' },
          { grupo: 'CONTRATO' },
          { grupo: 'MENSAJES' },
        ],
      });
      const cambiar = (grupo: string, activo: boolean) =>
        e.patch('/avisos/preferencias', { preferencias: [{ grupo, activo }] });
      const ajeno = await cambiar('ARREGLOS', false);
      expect([ajeno.status, codigoDe(ajeno)]).toEqual([400, 'GRUPO_NO_APLICA']);
      await cambiar('PAGOS', false).expect(200);

      await celular();
      await vaciar();
      await alerta('INQUILINO_EN_MORA');
      const vence = await alerta('CONTRATO_PROXIMO_A_VENCER');
      await despacho.despachar(TARDE);
      expect(recibidas()).toEqual([vence]);
      await cambiar('PAGOS', true).expect(200);
      expect(await ver(e.token)).toMatchObject({
        preferencias: Array(4).fill({ activo: true }) as object[],
      });
    });
  });

  describe('Qué se manda', () => {
    it('solo lo de las últimas 24 horas, posterior al registro y sin leer', async () => {
      // Los dos celulares antes que las alertas: registrar uno despacha con la hora de verdad y, según cuál sea, se
      // adelantaba a mandarle las de hoy.
      const reciente = await celular(e.token, antesDe(TARDE, 2 * HORA));
      const viejo = await celular(e.token, antesDe(TARDE, 200 * HORA));
      await alerta('INQUILINO_EN_MORA', {
        creado_en: antesDe(TARDE, 25 * HORA),
      });
      const deHoy = await alerta('INQUILINO_EN_MORA', {
        creado_en: antesDe(TARDE, 3 * HORA),
      });
      await alerta('INQUILINO_EN_MORA', { leida: true });
      const nueva = await alerta('INQUILINO_EN_MORA');
      await despacho.despachar(TARDE);
      const recibidasEn = (codigo: string) =>
        canal.enviados
          .filter(({ para }) => para === codigo)
          .map(({ alerta_id }) => alerta_id);
      expect(recibidasEn(reciente)).toEqual([nueva]);
      // Al que lleva más días le llegan las dos de hoy, no la de ayer.
      expect(recibidasEn(viejo)).toEqual([deHoy, nueva]);
    });

    it('el texto no lleva valores, nombres ni direcciones, y en los datos solo va el id de la alerta', async () => {
      const v = await e.vinculado();
      await celular();
      await celular(v.inquilino);
      const { inquilino_id } = await prisma.contrato.findUniqueOrThrow({
        where: { id: v.id },
      });
      await vaciar();
      for (const tipo of Object.values(TipoAlerta)) {
        await alerta(tipo);
        await alerta(tipo, { inquilino_id });
      }
      await despacho.despachar(TARDE);
      expect(canal.enviados).toHaveLength(2 * Object.values(TipoAlerta).length);
      for (const mensaje of canal.enviados) {
        expect(Object.keys(mensaje).sort()).toEqual([
          'alerta_id',
          'cuerpo',
          'para',
          'titulo',
        ]);
        expect(`${mensaje.titulo} ${mensaje.cuerpo}`).not.toMatch(
          /\d|\$|Fermin|Zubizarreta|Calle|Rosalba|undefined/,
        );
        expect(mensaje.cuerpo.length).toBeGreaterThan(10);
      }
    });

    it('sale en grupos de hasta 100', async () => {
      await celular();
      await prisma.alerta.createMany({
        data: Array.from({ length: 230 }, () => ({
          arrendador_id: e.arrendadorId,
          tipo: 'PAGO_ANOTADO' as const,
          mensaje: 'x',
          creado_en: antesDe(TARDE, HORA),
        })),
      });
      await despacho.despachar(TARDE);
      expect(canal.grupos.every((cantidad) => cantidad <= 100)).toBe(true);
      expect(new Set(recibidas()).size).toBe(230);
    });
  });

  describe('Una sola vez', () => {
    it('dos despachos a la vez, y uno después, mandan cada aviso una sola vez', async () => {
      await celular();
      await celular();
      const ids = await Promise.all(
        Array.from({ length: 6 }, () => alerta('INQUILINO_EN_MORA')),
      );
      await Promise.all([
        despacho.despachar(TARDE),
        despacho.despachar(TARDE),
        despacho.despachar(TARDE),
      ]);
      await despacho.despachar(TARDE);
      expect(recibidas().sort()).toEqual([...ids, ...ids].sort());
    });

    it('si el proveedor está ocupado se repite hasta tres veces y ya; si no se sabe si llegó, no se repite', async () => {
      await celular();
      await alerta('INQUILINO_EN_MORA');
      canal.alEnviar = () =>
        Promise.reject(new FalloPush('proveedor ocupado', true));
      for (let i = 0; i < 6; i += 1) {
        await despacho.despachar(new Date(TARDE.getTime() + i * 5 * MINUTO));
      }
      expect(canal.grupos).toHaveLength(3);
      expect(await prisma.envioPush.findMany()).toMatchObject([
        { estado: 'FALLIDO', intentos: 3 },
      ]);

      canal.olvidar();
      await alerta('INQUILINO_EN_MORA');
      canal.alEnviar = () =>
        Promise.reject(new FalloPush('sin respuesta', false));
      await despacho.despachar(TARDE);
      await despacho.despachar(new Date(TARDE.getTime() + 10 * MINUTO));
      expect(canal.grupos).toHaveLength(1);
    });

    it('un reintento que sale bien llega una vez, también con dos despachos a la vez', async () => {
      await celular();
      const id = await alerta('INQUILINO_EN_MORA');
      canal.alEnviar = () => Promise.reject(new FalloPush('ocupado', true));
      await despacho.despachar(TARDE);
      canal.alEnviar = undefined;
      const luego = new Date(TARDE.getTime() + 5 * MINUTO);
      await Promise.all([despacho.despachar(luego), despacho.despachar(luego)]);
      expect(recibidas()).toEqual([id]);
    });
  });

  describe('De noche', () => {
    it('de 9 p. m. a 7 a. m. solo sale lo urgente; lo demás, en la mañana', async () => {
      const v = await e.vinculado();
      await celular(e.token, antesDe(TARDE, 96 * HORA));
      await vaciar();
      const cuando = { creado_en: antesDe(aLas(0), 2 * HORA) };
      const alta = await alerta('SOLICITUD_MANTENIMIENTO_CREADA', {
        ...cuando,
        solicitud_mantenimiento_id: await arreglo('ALTO', v),
      });
      const desacuerdo = await alerta('DESACUERDO_ABIERTO', cuando);
      const baja = await alerta('SOLICITUD_MANTENIMIENTO_CREADA', {
        ...cuando,
        solicitud_mantenimiento_id: await arreglo('BAJO', v),
      });
      const mora = await alerta('INQUILINO_EN_MORA', cuando);

      await despacho.despachar(aLas(0, 5));
      expect(recibidas().sort()).toEqual([alta, desacuerdo].sort());
      await despacho.despachar(aLas(6, 59));
      expect(canal.enviados).toHaveLength(2);
      await despacho.despachar(aLas(7));
      expect(recibidas().slice(2).sort()).toEqual([baja, mora].sort());

      canal.olvidar();
      await alerta('INQUILINO_EN_MORA', { creado_en: aLas(20) });
      await despacho.despachar(aLas(21));
      expect(canal.enviados).toEqual([]);
      await despacho.despachar(aLas(20, 59));
      expect(canal.enviados).toHaveLength(1);
    });
  });

  describe('Respuestas del proveedor', () => {
    it('DeviceNotRegistered apaga el celular, al enviar o en el recibo de después', async () => {
      const uno = await celular();
      const dos = await celular();
      await alerta('INQUILINO_EN_MORA');
      canal.alEnviar = (mensajes) =>
        Promise.resolve(
          mensajes.map(({ para }) =>
            para === uno
              ? { ok: false as const, error: 'SIN_DISPOSITIVO' as const }
              : { ok: true as const, ticket: 't-dos' },
          ),
        );
      await despacho.despachar(TARDE);
      const activos = async () =>
        (
          await prisma.dispositivoPush.findMany({ where: { activo: true } })
        ).map(({ codigo }) => codigo);
      expect(await activos()).toEqual([dos]);

      canal.respuestas.set('t-dos', { ok: false, error: 'SIN_DISPOSITIVO' });
      await despacho.despachar(new Date(TARDE.getTime() + 20 * MINUTO));
      expect(await activos()).toEqual([]);

      // Si la app vuelve, se registra y recibe solo lo nuevo.
      await registrar(e.token, dos).expect(200);
      expect(await activos()).toEqual([dos]);
    });
  });

  describe('Después de una petición', () => {
    it('la respuesta no espera el envío ni se daña si el proveedor falla', async () => {
      const v = await e.vinculado();
      await registrar(v.inquilino, codigoNuevo()).expect(200);
      await despacho.enReposo();
      canal.olvidar();
      // Como si fuera de tarde: de noche un pago aprobado espera a la mañana y no habría ningún envío colgado.
      const despachar = despacho.despachar.bind(
        despacho,
      ) as DespachoService['despachar'];
      const espia = jest
        .spyOn(despacho, 'despachar')
        .mockImplementation(() => despachar(TARDE));
      let soltar = () => {};
      const colgado = new Promise<never>((_ok, mal) => {
        soltar = () => mal(new Error('proveedor caído'));
      });
      canal.alEnviar = () => colgado;
      const pago = idDe(await e.reportar(v).expect(201));
      // La aprobación crea la alerta del inquilino; el envío queda colgado y aun así responde.
      await e.patch(`/pagos/${pago}/aprobar`).expect(200);
      await e.get('/avisos/preferencias').expect(200);
      while (canal.grupos.length === 0) {
        await new Promise((listo) => setTimeout(listo, 10));
      }
      soltar();
      await despacho.enReposo();
      espia.mockRestore();
    });

    it('una consulta o una petición que falla no despachan', async () => {
      await despacho.enReposo();
      const espia = jest.spyOn(despacho, 'despachar');
      await e.get('/avisos/preferencias').expect(200);
      await registrar(e.token, 'no-es-un-codigo').expect(400);
      await despacho.enReposo();
      expect(espia).not.toHaveBeenCalled();
      await registrar(e.token, codigoNuevo()).expect(200);
      await despacho.enReposo();
      expect(espia).toHaveBeenCalledTimes(1);
      espia.mockRestore();
    });

    it('con «desactivado» no se aparta ni sale nada', async () => {
      await celular();
      await vaciar();
      await alerta('INQUILINO_EN_MORA');
      canal.activo = false;
      const red = jest.spyOn(globalThis, 'fetch');
      await despacho.despachar(TARDE);
      await registrar(e.token, codigoNuevo()).expect(200);
      await despacho.enReposo();
      expect([canal.grupos, red.mock.calls]).toEqual([[], []]);
      expect(await prisma.envioPush.count()).toBe(0);
      expect(
        (await e.get('/avisos/preferencias').expect(200)).body,
      ).toMatchObject({ disponible: false });
      red.mockRestore();
    });
  });

  describe('POST /interno/despachar-avisos', () => {
    const llamar = (valor?: string) => {
      const peticion = request(app.getHttpServer()).post(
        '/interno/despachar-avisos?esperar=true',
      );
      return valor ? peticion.set('X-Tareas-Secret', valor) : peticion;
    };

    it('pide el secreto de las tareas diarias y dice cuántos salieron', async () => {
      await llamar().expect(401);
      await llamar('otro').expect(401);
      const hecho = await llamar(secreto).expect(200);
      expect(hecho.body).toEqual({ enviados: 0, fallidos: 0, por_repetir: 0 });
      await request(app.getHttpServer())
        .post('/interno/despachar-avisos')
        .set('X-Tareas-Secret', secreto)
        .expect(202);
      delete process.env.TAREAS_SECRET;
      await llamar(secreto).expect(503);
      process.env.TAREAS_SECRET = secreto;
    });
  });

  it('la purga de alertas viejas también borra sus envíos', async () => {
    await celular();
    await alerta('INQUILINO_EN_MORA');
    await despacho.despachar(TARDE);
    await prisma.alerta.updateMany({
      data: { leida: true, leida_en: antesDe(TARDE, 61 * 24 * HORA) },
    });
    await app.get(AlertaSchedulerService).purgarAlertasLeidas(TARDE);
    expect([
      await prisma.alerta.count(),
      await prisma.envioPush.count(),
    ]).toEqual([0, 0]);
  });
});
