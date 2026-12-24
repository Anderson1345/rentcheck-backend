import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PagoRespuestaDto } from '../src/pago/dto/pago-respuesta.dto';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketEnMemoria, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

interface Enlace {
  id: string;
  url: string;
  proposito: string;
  estado: string;
  respuesta: string | null;
  respondido_en: string | null;
}

const INVENTADO = 'A'.repeat(43);
const DIA = 86_400_000;

describe('Enlaces privados (e2e, BK1 F4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let bucket: BucketEnMemoria;
  let cerrar: () => Promise<void>;
  let e: Escenario;
  let otro: Escenario;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
    otro = await Escenario.crear(app, 'Otra Persona');
  });

  afterAll(() => cerrar());

  const abrir = (codigo: string) =>
    request(app.getHttpServer()).get(`/e/${codigo}`);
  const responder = (codigo: string, cuerpo: Record<string, string>) =>
    request(app.getHttpServer()).post(`/e/${codigo}`).type('form').send(cuerpo);
  const codigoDe = (enlace: Enlace) => enlace.url.split('/e/')[1];
  const error = (r: { body: unknown }) => (r.body as { codigo: string }).codigo;

  const anotar = async (contratoId: string, datos: object = {}) =>
    idDe(
      await e
        .post(`/contratos/${contratoId}/pagos`, {
          monto_centavos: 100_000_000,
          fecha: enDias(0),
          medio: 'EFECTIVO',
          recibido_por: 'Hermenegildo Quintanilla',
          ...datos,
        })
        .expect(201),
    );
  const crear = async (pagoId: string, proposito = 'RESPONDER_PAGO') =>
    (await e.post(`/pagos/${pagoId}/enlaces`, { proposito }).expect(201))
      .body as Enlace;

  /** Un pago anotado con su enlace para responder. */
  async function conEnlace(proposito?: string) {
    const v = await e.vinculado();
    const pagoId = await anotar(v.id);
    const enlace = await crear(pagoId, proposito);
    return { ...v, pagoId, enlace, codigo: codigoDe(enlace) };
  }
  const elPago = (id: string) =>
    prisma.pago.findUniqueOrThrow({ where: { id } });
  const respondidos = (pagoId: string) =>
    prisma.hecho.findMany({
      where: { pago_id: pagoId, tipo: 'PAGO_RESPONDIDO' },
      orderBy: { secuencia: 'asc' },
      select: { medio: true, antes: true, despues: true },
    });
  const desdeLaCuenta = (
    { inquilino }: Pick<Vinculado, 'inquilino'>,
    pagoId: string,
    cuerpo: object,
  ) => e.post(`/inquilino/pagos/${pagoId}/respuesta`, cuerpo, inquilino);

  describe('el arrendador', () => {
    it('crea el enlace, ve la dirección una sola vez y la base guarda solo la huella', async () => {
      const { enlace, codigo, id, pagoId } = await conEnlace();
      expect(enlace.url).toMatch(/^https?:\/\/[^/]+\/e\/[A-Za-z0-9_-]{43}$/);
      const fila = await prisma.enlacePrivado.findUniqueOrThrow({
        where: { id: enlace.id },
      });
      expect(JSON.stringify(fila)).not.toContain(codigo);
      expect(fila.codigo_hash).toMatch(/^[0-9a-f]{64}$/);
      const dias = (fila.vence_en.getTime() - fila.creado_en.getTime()) / DIA;
      expect(dias).toBeCloseTo(7, 5);

      const lista = await e.get('/enlaces?estado=VIGENTE').expect(200);
      expect(JSON.stringify(lista.body)).not.toContain(codigo);
      expect(JSON.stringify(lista.body)).not.toContain('url');
      expect(
        (lista.body as Enlace[]).find((x) => x.id === enlace.id),
      ).toMatchObject({
        proposito: 'RESPONDER_PAGO',
        estado: 'VIGENTE',
        respuesta: null,
        contrato: { id },
        pago: { id: pagoId, monto_centavos: 100_000_000 },
      });
      const hechos = await prisma.hecho.findMany({
        where: { contrato_id: id, tipo: 'ENLACE_CREADO' },
        select: { antes: true, despues: true, actor: true },
      });
      expect(hechos).toHaveLength(1);
      expect(JSON.stringify(hechos)).not.toContain(codigo);
    });

    it('solo él: lo ajeno es 404 y el inquilino no puede crear enlaces', async () => {
      const { pagoId, enlace, inquilino } = await conEnlace();
      const cuerpo = { proposito: 'VER_RECIBO' };
      await otro.post(`/pagos/${pagoId}/enlaces`, cuerpo).expect(404);
      await otro.post(`/enlaces/${enlace.id}/anular`).expect(404);
      expect((await otro.get('/enlaces').expect(200)).body).toEqual([]);
      await e.post(`/pagos/${pagoId}/enlaces`, cuerpo, inquilino).expect(401);
      await e
        .post(`/pagos/${pagoId}/enlaces`, { proposito: 'OTRO' })
        .expect(400);
    });

    it('para responder, el pago lo tuvo que anotar el arrendador y seguir sin respuesta', async () => {
      const v = await e.vinculado();
      const reportado = idDe(await e.reportar(v).expect(201));
      const pedir = (id: string, proposito: string) =>
        e.post(`/pagos/${id}/enlaces`, { proposito });
      expect(error(await pedir(reportado, 'VER_RECIBO').expect(409))).toBe(
        'PAGO_NO_APROBADO',
      );
      await e.patch(`/pagos/${reportado}/aprobar`).expect(200);
      await pedir(reportado, 'VER_RECIBO').expect(201);
      expect(error(await pedir(reportado, 'RESPONDER_PAGO').expect(409))).toBe(
        'PAGO_NO_ADMITE_RESPUESTA',
      );
      const w = await e.vinculado();
      const anotado = await anotar(w.id);
      await desdeLaCuenta(w, anotado, { respuesta: 'CONFIRMO' }).expect(200);
      expect(error(await pedir(anotado, 'RESPONDER_PAGO').expect(409))).toBe(
        'PAGO_YA_RESPONDIDO',
      );
    });

    it('máximo 20 vigentes por contrato, también a la vez; anular uno libera el cupo', async () => {
      const { pagoId, enlace } = await conEnlace();
      for (let i = 0; i < 18; i += 1) await crear(pagoId, 'VER_RECIBO');
      const pedir = () =>
        e.post(`/pagos/${pagoId}/enlaces`, { proposito: 'VER_RECIBO' });
      const dos = await Promise.all([pedir(), pedir()]);
      expect(dos.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(error(await pedir().expect(409))).toBe('DEMASIADOS_ENLACES');
      await e.post(`/enlaces/${enlace.id}/anular`).expect(200);
      await pedir().expect(201);
    });

    it('anular dos veces deja un solo hecho, y la lista se filtra por estado', async () => {
      const { enlace } = await conEnlace();
      const anular = () => e.post(`/enlaces/${enlace.id}/anular`).expect(200);
      const [uno] = await Promise.all([anular(), anular()]);
      expect(uno.body).toMatchObject({ id: enlace.id, estado: 'ANULADO' });
      const deEstado = async (estado: string) =>
        (
          (await e.get(`/enlaces?estado=${estado}`).expect(200))
            .body as Enlace[]
        ).map((x) => x.id);
      expect(await deEstado('ANULADO')).toContain(enlace.id);
      expect(await deEstado('VIGENTE')).not.toContain(enlace.id);
      await e.get('/enlaces?estado=X').expect(400);
      const { contrato_id } = await prisma.enlacePrivado.findUniqueOrThrow({
        where: { id: enlace.id },
      });
      expect(
        await prisma.hecho.count({
          where: { contrato_id, tipo: 'ENLACE_ANULADO' },
        }),
      ).toBe(1);
    });
  });

  describe('la página', () => {
    it('muestra el recibo sin cédula, dirección, teléfono, correo ni apellidos', async () => {
      const { codigo, id, pagoId } = await conEnlace();
      const html = (await abrir(codigo).expect(200)).text;
      for (const dato of [
        '$1.000.000',
        'Efectivo',
        'Hermenegildo',
        'Rosalba',
        'Fermin',
        'Está bien',
        'No fue así',
      ]) {
        expect(html).toContain(dato);
      }
      const contrato = await prisma.contrato.findUniqueOrThrow({
        where: { id },
        include: { unidad: { include: { inmueble: true } } },
      });
      const { inmueble } = contrato.unidad;
      const documento = await prisma.documentoEmitido.findFirstOrThrow({
        where: { pago_id: pagoId },
      });
      for (const dato of [
        'Zubizarreta',
        'Quintanilla',
        contrato.inquilino_cedula ?? '',
        contrato.inquilino_telefono,
        inmueble.direccion,
        inmueble.ciudad,
        contrato.unidad.nombre,
        '@',
        id,
        pagoId,
        documento.ruta,
        documento.codigo_verificacion,
        '<script',
      ]) {
        expect(dato).not.toBe('');
        expect(html).not.toContain(dato);
      }
    });

    it('un teléfono escrito en «quién recibió» no sale en la página', async () => {
      const v = await e.vinculado();
      const pagoId = await anotar(v.id, { recibido_por: '3118887766 Pedro' });
      const html = (await abrir(codigoDe(await crear(pagoId)))).text;
      expect(html).not.toContain('3118887766');
    });

    it('lleva las cabeceras públicas y solo la del formulario deja enviarlo', async () => {
      const { codigo, pagoId } = await conEnlace();
      const conFormulario = await abrir(codigo).expect(200);
      expect(conFormulario.headers).toMatchObject({
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex, nofollow',
        'referrer-policy': 'no-referrer',
      });
      const politica = (r: { headers: Record<string, string> }) =>
        r.headers['content-security-policy'];
      expect(politica(conFormulario)).toContain("form-action 'self'");
      expect(politica(conFormulario)).toContain("default-src 'none'");
      const soloVer = await abrir(codigoDe(await crear(pagoId, 'VER_RECIBO')));
      expect(soloVer.text).not.toContain('<form');
      expect(politica(soloVer)).toContain("form-action 'none'");
    });

    it('abrirla muchas veces no cambia ninguna fila', async () => {
      const { codigo, id } = await conEnlace();
      const foto = async () =>
        JSON.stringify([
          await prisma.enlacePrivado.findMany({ orderBy: { id: 'asc' } }),
          await prisma.pago.findMany({ where: { contrato_id: id } }),
          await prisma.contrato.findUnique({ where: { id } }),
          await prisma.hecho.count(),
          await prisma.alerta.count(),
          await prisma.documentoEmitido.count(),
        ]);
      const antes = await foto();
      for (let i = 0; i < 4; i += 1) await abrir(codigo).expect(200);
      await abrir(`${codigo}/recibo.pdf`).expect(200);
      expect(await foto()).toBe(antes);
    });

    it('el PDF pasa por el servidor; sin recibo no lo ofrece ni lo crea', async () => {
      const { codigo, pagoId } = await conEnlace('VER_RECIBO');
      expect((await abrir(codigo)).text).toContain(`/e/${codigo}/recibo.pdf`);
      const pdf = await abrir(`${codigo}/recibo.pdf`).expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(pdf.headers['content-disposition']).toMatch(/^attachment; /);
      expect(pdf.headers['cache-control']).toBe('no-store');
      const { ruta } = await prisma.documentoEmitido.findFirstOrThrow({
        where: { pago_id: pagoId },
      });
      expect(pdf.body as Buffer).toEqual(bucket.archivos.get(ruta));

      const guardado = bucket.archivos.get(ruta)!;
      bucket.archivos.delete(ruta);
      const caido = await abrir(`${codigo}/recibo.pdf`).expect(503);
      expect(caido.text).not.toContain(ruta);
      bucket.archivos.set(ruta, guardado);
    });

    it('si el pago se anula, lo dice y no deja responder', async () => {
      const { codigo, pagoId } = await conEnlace();
      await e
        .post(`/pagos/${pagoId}/anular`, { motivo: 'PAGO_REPETIDO' })
        .expect(200);
      const pagina = await abrir(codigo).expect(200);
      expect(pagina.text).toContain('Anulado');
      expect(pagina.text).not.toContain('<form');
      expect(pagina.text).not.toContain('recibo.pdf');
      await abrir(`${codigo}/recibo.pdf`).expect(404);
      await responder(codigo, { respuesta: 'ESTA_BIEN' }).expect(303);
      expect((await elPago(pagoId)).respuesta_inquilino).toBeNull();
    });
  });

  describe('lo que no sirve se ve igual', () => {
    it('vencido, anulado, con otro propósito e inventado: la misma página y el mismo 404', async () => {
      const vencido = await conEnlace();
      await prisma.enlacePrivado.update({
        where: { id: vencido.enlace.id },
        data: { vence_en: new Date(Date.now() - 1000) },
      });
      const anulado = await conEnlace();
      await e.post(`/enlaces/${anulado.enlace.id}/anular`).expect(200);
      const soloVer = await conEnlace('VER_RECIBO');

      const forma = (r: request.Response) => {
        const { date, etag, ...cabeceras } = r.headers as Record<
          string,
          string
        >;
        void date;
        void etag;
        return { estado: r.status, texto: r.text, cabeceras };
      };
      const cuerpo = { respuesta: 'ESTA_BIEN' };
      const patron = forma(await abrir(INVENTADO));
      expect(patron.estado).toBe(404);
      for (const codigo of [vencido.codigo, anulado.codigo, 'x', '%00', 'á']) {
        expect(forma(await abrir(encodeURI(codigo)))).toEqual(patron);
        expect(forma(await abrir(`${codigo}/recibo.pdf`))).toEqual(patron);
      }
      for (const codigo of [
        INVENTADO,
        vencido.codigo,
        anulado.codigo,
        soloVer.codigo,
      ]) {
        expect(forma(await responder(codigo, cuerpo))).toEqual(patron);
        expect(forma(await responder(codigo, {}))).toEqual(patron);
      }
      for (const { pagoId } of [vencido, anulado, soloVer]) {
        expect((await elPago(pagoId)).respuesta_inquilino).toBeNull();
      }
    });
  });

  describe('responder', () => {
    it('«Está bien» queda como respuesta del enlace, no de la cuenta, y la cuenta no cambia', async () => {
      const { codigo, pagoId, enlace } = await conEnlace();
      const envio = await responder(codigo, { respuesta: 'ESTA_BIEN' });
      expect(envio.status).toBe(303);
      expect(envio.headers.location).toBe(`/e/${codigo}`);
      const pagina = (await abrir(codigo).expect(200)).text;
      expect(pagina).toContain('Se respondió desde el enlace');
      expect(pagina).toContain('Está bien');
      expect(pagina).not.toContain('<form');
      expect(await elPago(pagoId)).toMatchObject({
        estado: 'APROBADO',
        respuesta_inquilino: 'CONFIRMO',
        respondido_medio: 'ENLACE',
      });
      expect(await respondidos(pagoId)).toEqual([
        {
          medio: 'ENLACE',
          antes: { respuesta: null },
          despues: { respuesta: 'CONFIRMO' },
        },
      ]);
      const visto = (await e.get(`/pagos/${pagoId}`).expect(200))
        .body as PagoRespuestaDto;
      expect(visto.respondido_medio).toBe('ENLACE');
      const lista = (await e.get('/enlaces?estado=RESPONDIDO').expect(200))
        .body as Enlace[];
      const fila = lista.find((x) => x.id === enlace.id);
      expect(fila?.respuesta).toBe('ESTA_BIEN');
      expect(fila?.respondido_en).not.toBeNull();
    });

    it('dos respuestas a la vez: queda una', async () => {
      const { codigo, pagoId, enlace } = await conEnlace();
      const [a, b] = await Promise.all([
        responder(codigo, { respuesta: 'ESTA_BIEN' }),
        responder(codigo, { respuesta: 'NO_FUE_ASI', texto: 'No' }),
      ]);
      expect([a.status, b.status]).toEqual([303, 303]);
      expect(await respondidos(pagoId)).toHaveLength(1);
      const pago = await elPago(pagoId);
      const fila = await prisma.enlacePrivado.findUniqueOrThrow({
        where: { id: enlace.id },
      });
      expect(fila.respuesta).toBe(
        pago.respuesta_inquilino === 'CONFIRMO' ? 'ESTA_BIEN' : 'NO_FUE_ASI',
      );
      expect(
        await prisma.desacuerdo.count({ where: { pago_id: pagoId } }),
      ).toBe(pago.respuesta_inquilino === 'CONFIRMO' ? 0 : 1);
    });

    it('dos enlaces del mismo pago: el segundo muestra lo que ya se respondió', async () => {
      const { codigo, pagoId } = await conEnlace();
      const segundo = codigoDe(await crear(pagoId));
      await responder(codigo, { respuesta: 'ESTA_BIEN' }).expect(303);
      const pagina = (await abrir(segundo).expect(200)).text;
      expect(pagina).toContain('Se respondió desde el enlace');
      expect(pagina).not.toContain('<form');
      await responder(segundo, { respuesta: 'NO_FUE_ASI' }).expect(303);
      expect((await elPago(pagoId)).respuesta_inquilino).toBe('CONFIRMO');
      expect(await respondidos(pagoId)).toHaveLength(1);
    });

    it('«No fue así» abre el desacuerdo con lo que contó y le avisa al arrendador', async () => {
      const { codigo, pagoId } = await conEnlace();
      const texto = '<b>Yo</b> entregué "más"\r\ny en otra fecha';
      await responder(codigo, { respuesta: 'NO_FUE_ASI', texto }).expect(303);
      const desacuerdo = await prisma.desacuerdo.findFirstOrThrow({
        where: { pago_id: pagoId },
        include: { versiones: true },
      });
      expect(desacuerdo).toMatchObject({
        tipo: 'NO_LO_ENTREGUE',
        resuelto_en: null,
      });
      expect(desacuerdo.versiones).toHaveLength(1);
      expect(desacuerdo.versiones[0]).toMatchObject({
        medio: 'ENLACE',
        texto: '<b>Yo</b> entregué "más"\ny en otra fecha',
      });
      expect(
        await prisma.alerta.count({
          where: { pago_id: pagoId, tipo: 'DESACUERDO_ABIERTO' },
        }),
      ).toBe(1);
      expect((await abrir(codigo)).text).not.toContain('<b>Yo</b>');
    });

    it('sin escoger, o con un texto muy largo, pide corregir y no guarda nada', async () => {
      const { codigo, pagoId } = await conEnlace();
      const vacio = await responder(codigo, { texto: '<i>hola' }).expect(400);
      expect(vacio.text).toContain('<form');
      expect(vacio.text).toContain('&lt;i&gt;hola');
      expect(vacio.headers['content-security-policy']).toContain(
        "form-action 'self'",
      );
      await responder(codigo, {
        respuesta: 'NO_FUE_ASI',
        texto: 'x'.repeat(501),
      }).expect(400);
      await responder(codigo, { 'respuesta[a]': 'ESTA_BIEN' }).expect(400);
      expect((await elPago(pagoId)).respuesta_inquilino).toBeNull();
    });

    it('la respuesta de la cuenta manda, y las dos quedan en los hechos', async () => {
      const uno = await conEnlace();
      await responder(uno.codigo, {
        respuesta: 'NO_FUE_ASI',
        texto: 'Eso no',
      }).expect(303);
      const r = await desdeLaCuenta(uno, uno.pagoId, {
        respuesta: 'CONFIRMO',
      }).expect(200);
      expect(r.body).toMatchObject({
        respuesta_inquilino: 'CONFIRMO',
        respondido_medio: 'APP',
        desacuerdo: { resolucion: 'SI_FUE_ASI' },
      });
      expect((await respondidos(uno.pagoId)).map((h) => h.medio)).toEqual([
        'ENLACE',
        'APP',
      ]);
      expect((await abrir(uno.codigo)).text).toContain(
        'Se respondió desde la cuenta',
      );
      await desdeLaCuenta(uno, uno.pagoId, { respuesta: 'NO_FUE_ASI' }).expect(
        409,
      );

      const dos = await conEnlace();
      await responder(dos.codigo, { respuesta: 'ESTA_BIEN' }).expect(303);
      await desdeLaCuenta(dos, dos.pagoId, {
        respuesta: 'NO_FUE_ASI',
        texto: 'Yo no respondí eso',
      }).expect(200);
      expect(
        await prisma.desacuerdo.count({
          where: { pago_id: dos.pagoId, resuelto_en: null },
        }),
      ).toBe(1);

      const tres = await conEnlace();
      await responder(tres.codigo, { respuesta: 'NO_FUE_ASI' }).expect(303);
      await desdeLaCuenta(tres, tres.pagoId, {
        respuesta: 'NO_FUE_ASI',
        texto: 'Lo repito desde mi cuenta',
      }).expect(200);
      const abierto = await prisma.desacuerdo.findMany({
        where: { pago_id: tres.pagoId },
        include: { versiones: { orderBy: { creado_en: 'asc' } } },
      });
      expect(abierto).toHaveLength(1);
      expect(abierto[0].versiones.map((x) => x.medio)).toEqual([
        'ENLACE',
        'APP',
      ]);
    });

    it('sirve para quien no tiene cuenta', async () => {
      const contrato = await e.contrato();
      const pagoId = await anotar(contrato.id);
      const codigo = codigoDe(await crear(pagoId));
      await responder(codigo, { respuesta: 'ESTA_BIEN' }).expect(303);
      expect((await elPago(pagoId)).respondido_medio).toBe('ENLACE');
    });
  });

  it('la página tiene límite de peticiones por dirección', async () => {
    jest.restoreAllMocks();
    try {
      const estados: number[] = [];
      for (let i = 0; i < 21; i += 1) {
        estados.push((await abrir(INVENTADO)).status);
      }
      expect(estados.slice(0, 20).every((s) => s === 404)).toBe(true);
      expect(estados[20]).toBe(429);
    } finally {
      jest
        .spyOn(ThrottlerGuard.prototype, 'canActivate')
        .mockResolvedValue(true);
    }
  });

  it('el código no sale en los registros del servidor, ni con el diagnóstico de IP encendido', async () => {
    const { codigo } = await conEnlace();
    const lineas: string[] = [];
    const espias = (['log', 'warn', 'error', 'debug'] as const).map((nivel) =>
      jest
        .spyOn(Logger.prototype, nivel)
        .mockImplementation((...partes: unknown[]) => {
          lineas.push(partes.map(String).join(' '));
        }),
    );
    process.env.LOG_IP_DIAGNOSTICO = 'true';
    const otra = await levantarSinLimpiar();
    try {
      const servidor = otra.getHttpServer();
      await request(servidor).get(`/e/${codigo}?x=1`).expect(200);
      await request(servidor).get(`/E/${codigo}/recibo.pdf`);
      await request(servidor).get(`/e/${codigo}/nada`).expect(404);
      await request(servidor).post(`/e/${codigo}`).expect(400);
      expect(lineas.join('\n')).toContain('/e/');
      expect(lineas.join('\n')).not.toContain(codigo);
    } finally {
      delete process.env.LOG_IP_DIAGNOSTICO;
      espias.forEach((espia) => espia.mockRestore());
      await otra.close();
    }
  });

  /** Otra instancia de la aplicación sobre los mismos datos, con las variables de este momento. */
  async function levantarSinLimpiar() {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AlmacenamientoService)
      .useValue(bucket)
      .compile();
    const nueva = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(nueva);
    await nueva.init();
    return nueva;
  }
});
