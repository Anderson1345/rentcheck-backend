// N1-B2: paz y salvo de cánones con fecha de corte (hoy en Bogotá), consecutivo propio PS-000045, huella
// SHA-256 y QR a la página pública. Emisión del arrendador, lectura y descarga del arrendador y del
// inquilino del contrato, procedencia, idempotencia, concurrencia y permisos.
import { HttpStatus, INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test, TestingModule } from '@nestjs/testing';
import {
  EstadoContrato,
  EstadoPago,
  TipoDocumentoEmitido,
} from '@prisma/client';
import { createHash } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { PazYSalvoService } from '../src/recibo/paz-y-salvo.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias, fechaISO } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import { textoDelPdf, textoVisibleDelPdf } from './helpers/texto-pdf.helper';

jest.setTimeout(120_000);

interface PazYSalvoRespuesta {
  id: string;
  numero: number;
  etiqueta: string;
  fecha_corte: string;
  emitido_en: string;
  codigo_verificacion: string;
  url_firmada: string | null;
  hash_sha256: string;
  url_verificacion: string;
  anulado: boolean;
}
interface CuerpoError {
  statusCode: number;
  codigo: string;
  detalles?: {
    motivo?: string;
    cantidad?: number;
    total_pendiente_centavos?: number;
  };
}
interface PeriodoApi {
  periodo: string;
  estado: string;
}

const URL_FIRMADA = /^https:\/\/.*\.supabase\.co\/storage\/v1\/object\/sign\//;
const CANON = 1_000_000;

describe('Paz y salvo (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let almacenamiento: AlmacenamientoService;
  let pazYSalvo: PazYSalvoService;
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
    almacenamiento = app.get(AlmacenamientoService);
    pazYSalvo = app.get(PazYSalvoService);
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

  async function nuevoArrendador() {
    contador += 1;
    const { access_token, arrendador } = await registrarArrendador(
      app,
      `Arrendadora Secreta ${contador}`,
      `paz-${contador}@correo.com`,
    );
    return { token: access_token, arrendadorId: arrendador.id };
  }

  type Arrendador = Awaited<ReturnType<typeof nuevoArrendador>>;

  /** Un contrato del arrendador que empezó hace `inicioDias` días (0 = empieza hoy: un solo período por vencer). */
  async function nuevoContrato(
    a: Arrendador,
    opciones: { inicioDias?: number; conInquilino?: boolean } = {},
  ) {
    contador += 1;
    const inicioDias = opciones.inicioDias ?? 0;
    const inmueble = await crearInmueble(app, a.token, `PS-${contador}`);
    const inquilino = await crearInquilino(app, a.token);
    const contrato = await crearContrato(
      app,
      a.token,
      inmueble.unidades[0].id,
      inquilino.id,
      {
        fecha_inicio: enDias(inicioDias),
        fecha_fin: enDias(inicioDias + 365),
      },
    );
    const inquilinoToken = opciones.conInquilino
      ? await autenticarInquilino(
          app,
          contrato.codigo_acceso?.codigo ?? '',
          `inquilino-paz-${contador}@correo.com`,
        )
      : '';
    return { contratoId: contrato.id, inquilinoToken, ...a };
  }

  type Contrato = Awaited<ReturnType<typeof nuevoContrato>>;

  async function periodosDe(c: Contrato): Promise<PeriodoApi[]> {
    const r = await request(app.getHttpServer())
      .get(`/contratos/${c.contratoId}/estado-cuenta`)
      .set('Authorization', `Bearer ${c.token}`)
      .expect(HttpStatus.OK);
    return (r.body as { periodos: PeriodoApi[] }).periodos;
  }

  function crearPago(
    c: Contrato,
    periodo: string,
    estado: EstadoPago,
    monto = CANON,
  ) {
    return prisma.pago.create({
      data: {
        arrendador_id: c.arrendadorId,
        contrato_id: c.contratoId,
        monto_centavos: monto,
        fecha_reportada: hoyEnBogota(),
        periodo: new Date(periodo),
        estado,
      },
    });
  }

  /** Paga todos los períodos de hoy hacia atrás, salvo los que se indican (por posición). */
  async function pagarPeriodos(
    c: Contrato,
    especiales: Record<number, 'SIN_PAGO' | 'PARCIAL' | 'EN_REVISION'> = {},
  ) {
    const periodos = await periodosDe(c);
    for (const [i, p] of periodos.entries()) {
      const especial = especiales[i];
      if (especial === 'SIN_PAGO') continue;
      if (especial === 'PARCIAL') {
        await crearPago(c, p.periodo, EstadoPago.APROBADO, CANON / 2);
      } else if (especial === 'EN_REVISION') {
        await crearPago(c, p.periodo, EstadoPago.PENDIENTE);
      } else {
        await crearPago(c, p.periodo, EstadoPago.APROBADO);
      }
    }
    return periodos;
  }

  const emitir = (token: string, contratoId: string) =>
    request(app.getHttpServer())
      .post(`/contratos/${contratoId}/paz-y-salvo`)
      .set('Authorization', `Bearer ${token}`);
  const listar = (token: string, contratoId: string) =>
    request(app.getHttpServer())
      .get(`/contratos/${contratoId}/paz-y-salvo`)
      .set('Authorization', `Bearer ${token}`);
  const descargar = (token: string, contratoId: string, documentoId: string) =>
    request(app.getHttpServer())
      .get(`/contratos/${contratoId}/paz-y-salvo/${documentoId}`)
      .set('Authorization', `Bearer ${token}`);
  const listarComoInquilino = (token: string, contratoId: string) =>
    request(app.getHttpServer())
      .get(`/inquilino/contratos/${contratoId}/paz-y-salvo`)
      .set('Authorization', `Bearer ${token}`);
  const descargarComoInquilino = (
    token: string,
    contratoId: string,
    documentoId: string,
  ) =>
    request(app.getHttpServer())
      .get(`/inquilino/contratos/${contratoId}/paz-y-salvo/${documentoId}`)
      .set('Authorization', `Bearer ${token}`);
  const filasDe = (arrendadorId: string) =>
    prisma.documentoEmitido.findMany({
      where: { arrendador_id: arrendadorId, tipo: 'PAZ_Y_SALVO' },
      orderBy: { numero: 'asc' },
    });
  const archivosDe = async (arrendadorId: string) =>
    (await almacenamiento.listar(`paz-y-salvo/${arrendadorId}`)).filter(
      (a) => !a.esCarpeta,
    );

  describe('emisión y procedencia', () => {
    it('un contrato sin deuda recibe su paz y salvo: 201, PS-000001, fecha de corte de hoy y PDF válido', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED);
      const doc = r.body as PazYSalvoRespuesta;
      expect(doc.numero).toBe(1);
      expect(doc.etiqueta).toBe('PS-000001');
      expect(doc.fecha_corte.slice(0, 10)).toBe(fechaISO(hoyEnBogota()));
      expect(doc.hash_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(doc.codigo_verificacion).toMatch(/^[A-HJ-NP-Z2-9]{20}$/);
      expect(doc.url_verificacion).toMatch(
        new RegExp(`/verificar/paz-y-salvo/${doc.codigo_verificacion}$`),
      );
      expect(doc.url_firmada).toMatch(URL_FIRMADA);
      expect(doc.anulado).toBe(false);
      expect(Date.parse(doc.emitido_en)).not.toBeNaN();

      const [fila] = await filasDe(c.arrendadorId);
      expect(fila.id).toBe(doc.id);
      expect(fila.tipo).toBe(TipoDocumentoEmitido.PAZ_Y_SALVO);
      expect(fila.pago_id).toBeNull();
      expect(fila.contrato_id).toBe(c.contratoId);
      expect(fila.anulado_en).toBeNull();
      expect(fila.ruta).toMatch(
        new RegExp(
          `^paz-y-salvo/${c.arrendadorId}/paz-y-salvo-000001-[0-9a-f]{10}\\.pdf$`,
        ),
      );
    });

    it('la huella de la API es el SHA-256 del PDF descargado, que trae el número, el código y el QR a la ruta de paz y salvo', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      const doc = (
        await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED)
      ).body as PazYSalvoRespuesta;
      const descarga = await fetch(doc.url_firmada ?? '');
      expect(descarga.status).toBe(200);
      const pdf = Buffer.from(await descarga.arrayBuffer());
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(createHash('sha256').update(pdf).digest('hex')).toBe(
        doc.hash_sha256,
      );
      const texto = textoDelPdf(pdf);
      expect(texto).toContain('Paz y salvo de cánones de arrendamiento');
      expect(texto).toContain('PS-000001');
      expect(texto).toContain(doc.url_verificacion);
      expect(texto).toContain(doc.codigo_verificacion);
      const visible = textoVisibleDelPdf(pdf);
      expect(visible).not.toMatch(/REF-[0-9A-Z]{5}-[0-9A-Z]{5}/);
      const contrato = await prisma.contrato.findUniqueOrThrow({
        where: { id: c.contratoId },
        select: { inquilino_cedula: true, inquilino_nombre: true },
      });
      expect(visible).not.toContain(contrato.inquilino_cedula);
      expect(visible).toContain(contrato.inquilino_nombre);
    });

    it('la segunda solicitud del mismo día devuelve 200 con el mismo documento, sin consumir número', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      const primero = (
        await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED)
      ).body as PazYSalvoRespuesta;
      const segundo = (
        await emitir(c.token, c.contratoId).expect(HttpStatus.OK)
      ).body as PazYSalvoRespuesta;
      expect(segundo.id).toBe(primero.id);
      expect(segundo.numero).toBe(1);
      expect(segundo.hash_sha256).toBe(primero.hash_sha256);
      expect(segundo.emitido_en).toBe(primero.emitido_en);
      expect(await filasDe(c.arrendadorId)).toHaveLength(1);
      expect(await archivosDe(c.arrendadorId)).toHaveLength(1);
    });

    it('con todos los períodos pagados (contrato con historial) también procede', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        inicioDias: -100,
      });
      await pagarPeriodos(c);
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED);
      expect((r.body as PazYSalvoRespuesta).numero).toBe(1);
    });

    it.each([EstadoContrato.VENCIDO, EstadoContrato.TERMINADO_ANTICIPADAMENTE])(
      'un contrato %s sin deuda procede',
      async (estado) => {
        const c = await nuevoContrato(await nuevoArrendador());
        await prisma.contrato.update({
          where: { id: c.contratoId },
          data: { estado },
        });
        await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED);
      },
    );

    it('un contrato PROGRAMADO o CANCELADO responde 409 PAZ_Y_SALVO_NO_PROCEDE con motivo ESTADO_CONTRATO', async () => {
      const a = await nuevoArrendador();
      const programado = await nuevoContrato(a, { inicioDias: 20 });
      const cancelado = await nuevoContrato(a);
      await prisma.contrato.update({
        where: { id: cancelado.contratoId },
        data: { estado: EstadoContrato.CANCELADO },
      });
      for (const c of [programado, cancelado]) {
        const r = await emitir(c.token, c.contratoId).expect(
          HttpStatus.CONFLICT,
        );
        const cuerpo = r.body as CuerpoError;
        expect(cuerpo.codigo).toBe('PAZ_Y_SALVO_NO_PROCEDE');
        expect(cuerpo.detalles?.motivo).toBe('ESTADO_CONTRATO');
      }
      expect(await filasDe(a.arrendadorId)).toHaveLength(0);
    });

    it('períodos VENCIDOS → 409 DEUDA_VENCIDA con cantidad y total en centavos (el período abierto no cuenta)', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        inicioDias: -100,
      });
      const periodos = await periodosDe(c);
      const vencidos = periodos.filter((p) => p.estado === 'VENCIDO').length;
      expect(vencidos).toBeGreaterThanOrEqual(3);
      expect(
        periodos.filter((p) => p.estado !== 'VENCIDO').map((p) => p.estado),
      ).toEqual(['PENDIENTE']);
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CONFLICT);
      const cuerpo = r.body as CuerpoError;
      expect(cuerpo.codigo).toBe('PAZ_Y_SALVO_NO_PROCEDE');
      expect(cuerpo.detalles).toEqual({
        motivo: 'DEUDA_VENCIDA',
        cantidad: vencidos,
        total_pendiente_centavos: vencidos * CANON,
      });
      expect(await filasDe(c.arrendadorId)).toHaveLength(0);
    });

    it('un período PARCIAL → 409 DEUDA_VENCIDA por lo que falta', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        inicioDias: -100,
      });
      await pagarPeriodos(c, { 0: 'PARCIAL' });
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CONFLICT);
      expect((r.body as CuerpoError).detalles).toEqual({
        motivo: 'DEUDA_VENCIDA',
        cantidad: 1,
        total_pendiente_centavos: CANON / 2,
      });
    });

    it('un período EN_REVISION → 409 PAGO_EN_REVISION', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        inicioDias: -100,
      });
      await pagarPeriodos(c, { 0: 'EN_REVISION' });
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CONFLICT);
      const cuerpo = r.body as CuerpoError;
      expect(cuerpo.codigo).toBe('PAZ_Y_SALVO_NO_PROCEDE');
      expect(cuerpo.detalles).toEqual({ motivo: 'PAGO_EN_REVISION' });
    });

    it('con VENCIDO, PARCIAL y EN_REVISION a la vez manda la deuda (VENCIDO + PARCIAL)', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        inicioDias: -100,
      });
      await pagarPeriodos(c, {
        0: 'SIN_PAGO',
        1: 'PARCIAL',
        2: 'EN_REVISION',
      });
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CONFLICT);
      expect((r.body as CuerpoError).detalles).toEqual({
        motivo: 'DEUDA_VENCIDA',
        cantidad: 2,
        total_pendiente_centavos: CANON + CANON / 2,
      });
    });

    it('solo períodos por vencer (PENDIENTE con fecha límite de hoy o futura) → 201', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      const periodos = await periodosDe(c);
      expect(periodos.map((p) => p.estado)).toEqual(['PENDIENTE']);
      await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED);
    });

    it('una deuda que se paga después permite emitir (el estado se calcula en el momento)', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        inicioDias: -100,
      });
      await emitir(c.token, c.contratoId).expect(HttpStatus.CONFLICT);
      await pagarPeriodos(c);
      await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED);
    });
  });

  describe('consecutivo y concurrencia', () => {
    it('la serie PS es independiente de la de recibos (R) y de otros arrendadores', async () => {
      const a = await nuevoArrendador();
      const b = await nuevoArrendador();
      const c1 = await nuevoContrato(a);
      const c2 = await nuevoContrato(a);
      const cb = await nuevoContrato(b);

      // El arrendador A ya tiene un recibo R-000001.
      const pago = await crearPago(
        c1,
        hoyEnBogota().toISOString(),
        EstadoPago.APROBADO,
      );
      const recibo = await request(app.getHttpServer())
        .get(`/pagos/${pago.id}/recibo`)
        .set('Authorization', `Bearer ${a.token}`)
        .expect(HttpStatus.OK);
      expect((recibo.body as { etiqueta: string }).etiqueta).toBe('R-000001');

      const ps1 = (await emitir(a.token, c1.contratoId).expect(201))
        .body as PazYSalvoRespuesta;
      const ps2 = (await emitir(a.token, c2.contratoId).expect(201))
        .body as PazYSalvoRespuesta;
      const psB = (await emitir(b.token, cb.contratoId).expect(201))
        .body as PazYSalvoRespuesta;
      expect(ps1.etiqueta).toBe('PS-000001');
      expect(ps2.etiqueta).toBe('PS-000002');
      expect(psB.etiqueta).toBe('PS-000001');

      // Y el recibo siguiente de A sigue la serie R, no la PS.
      const otroPago = await crearPago(
        c2,
        hoyEnBogota().toISOString(),
        EstadoPago.APROBADO,
      );
      const recibo2 = await request(app.getHttpServer())
        .get(`/pagos/${otroPago.id}/recibo`)
        .set('Authorization', `Bearer ${a.token}`)
        .expect(HttpStatus.OK);
      expect((recibo2.body as { etiqueta: string }).etiqueta).toBe('R-000002');
    });

    it('dos o más solicitudes simultáneas del mismo contrato producen un solo documento', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      const respuestas = await Promise.all(
        [1, 2, 3, 4].map(() => emitir(c.token, c.contratoId)),
      );
      const estados = respuestas.map((r) => r.status).sort();
      expect(estados).toEqual([200, 200, 200, 201]);
      const ids = new Set(
        respuestas.map((r) => (r.body as PazYSalvoRespuesta).id),
      );
      expect(ids.size).toBe(1);
      expect(await filasDe(c.arrendadorId)).toHaveLength(1);
      expect(await archivosDe(c.arrendadorId)).toHaveLength(1);
    });

    it('contratos distintos del mismo arrendador en paralelo: números 1..3 sin saltos ni huérfanos', async () => {
      const a = await nuevoArrendador();
      const contratos = [
        await nuevoContrato(a),
        await nuevoContrato(a),
        await nuevoContrato(a),
      ];
      const respuestas = await Promise.all(
        contratos.map((c) => emitir(a.token, c.contratoId)),
      );
      for (const r of respuestas) {
        expect(r.status).toBe(HttpStatus.CREATED);
      }
      const filas = await filasDe(a.arrendadorId);
      expect(filas.map((f) => f.numero)).toEqual([1, 2, 3]);
      expect(await archivosDe(a.arrendadorId)).toHaveLength(3);
    });

    it('si otra instancia gana el número en la base, reintenta con el siguiente sin saltos ni huérfanos', async () => {
      const a = await nuevoArrendador();
      const nuestro = await nuevoContrato(a);
      const delOtro = await nuevoContrato(a);
      let primera = true;
      const real = (datos: Parameters<PazYSalvoService['insertarFila']>[0]) =>
        prisma.documentoEmitido.createMany({
          data: [datos],
          skipDuplicates: true,
        });
      const doble = async (
        datos: Parameters<PazYSalvoService['insertarFila']>[0],
      ) => {
        if (primera) {
          primera = false;
          await real({
            ...datos,
            contrato_id: delOtro.contratoId,
            codigo_verificacion: 'ZZZZZZZZZZZZZZZZZZZZ',
            ruta: 'paz-y-salvo/ganador-simulado.pdf',
          });
        }
        return real(datos);
      };
      jest
        .spyOn(pazYSalvo, 'insertarFila')
        .mockImplementation(
          doble as unknown as PazYSalvoService['insertarFila'],
        );

      const r = await emitir(a.token, nuestro.contratoId).expect(
        HttpStatus.CREATED,
      );
      expect((r.body as PazYSalvoRespuesta).numero).toBe(2);
      expect((await filasDe(a.arrendadorId)).map((f) => f.numero)).toEqual([
        1, 2,
      ]);
      expect(await archivosDe(a.arrendadorId)).toHaveLength(1);
    });
  });

  describe('fallos de almacenamiento y de la base', () => {
    it('si falla la subida: error, ninguna fila y el siguiente intento sigue siendo el número 1', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      jest
        .spyOn(almacenamiento, 'subirArchivo')
        .mockRejectedValueOnce(new Error('storage caído'));
      await emitir(c.token, c.contratoId).expect(
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
      expect(await filasDe(c.arrendadorId)).toHaveLength(0);
      expect(await archivosDe(c.arrendadorId)).toHaveLength(0);
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED);
      expect((r.body as PazYSalvoRespuesta).numero).toBe(1);
    });

    it('si falla la fila después de subir: se borra el huérfano y no se consume número', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      const subir = jest.spyOn(almacenamiento, 'subirArchivo');
      const eliminar = jest.spyOn(almacenamiento, 'eliminarArchivo');
      jest
        .spyOn(pazYSalvo, 'insertarFila')
        .mockRejectedValueOnce(new Error('BD caída'));
      await emitir(c.token, c.contratoId).expect(
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
      expect(eliminar).toHaveBeenCalledWith(subir.mock.calls[0][1]);
      expect(await archivosDe(c.arrendadorId)).toHaveLength(0);
      expect(await filasDe(c.arrendadorId)).toHaveLength(0);
      const r = await emitir(c.token, c.contratoId).expect(HttpStatus.CREATED);
      expect((r.body as PazYSalvoRespuesta).numero).toBe(1);
    });
  });

  describe('lectura y descarga del arrendador', () => {
    it('lista sus paz y salvo (más reciente primero) y descarga uno con URL firmada nueva', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      expect((await listar(c.token, c.contratoId).expect(200)).body).toEqual(
        [],
      );
      const doc = (await emitir(c.token, c.contratoId).expect(201))
        .body as PazYSalvoRespuesta;

      const lista = (await listar(c.token, c.contratoId).expect(200))
        .body as PazYSalvoRespuesta[];
      expect(lista).toHaveLength(1);
      expect(lista[0].id).toBe(doc.id);
      expect(lista[0].etiqueta).toBe('PS-000001');
      expect(lista[0].url_firmada).toMatch(URL_FIRMADA);

      const uno = (await descargar(c.token, c.contratoId, doc.id).expect(200))
        .body as PazYSalvoRespuesta;
      expect(uno.id).toBe(doc.id);
      expect(uno.hash_sha256).toBe(doc.hash_sha256);
      expect(uno.url_firmada).toMatch(URL_FIRMADA);
    });

    it('nunca expone rutas del bucket fuera de la URL firmada', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      const doc = (await emitir(c.token, c.contratoId).expect(201))
        .body as PazYSalvoRespuesta;
      for (const cuerpo of [
        doc,
        (await listar(c.token, c.contratoId).expect(200)).body,
        (await descargar(c.token, c.contratoId, doc.id).expect(200)).body,
      ]) {
        const plano = JSON.stringify(cuerpo).replace(
          /"url_firmada":"[^"]*"/g,
          '"url_firmada":null',
        );
        // La ruta del bucket lleva el id del arrendador; el enlace de verificación ("/verificar/paz-y-salvo/…") no.
        expect(plano).not.toMatch(new RegExp('paz-y-salvo/[0-9a-f]{8}-'));
        expect(plano).not.toContain('"ruta"');
      }
    });

    it('un contrato ajeno, inexistente o con id inválido responde 404 en emitir, listar y descargar', async () => {
      const a = await nuevoArrendador();
      const b = await nuevoArrendador();
      const deA = await nuevoContrato(a);
      const doc = (await emitir(a.token, deA.contratoId).expect(201))
        .body as PazYSalvoRespuesta;
      const inexistente = '00000000-0000-4000-8000-000000000000';

      await emitir(b.token, deA.contratoId).expect(HttpStatus.NOT_FOUND);
      await listar(b.token, deA.contratoId).expect(HttpStatus.NOT_FOUND);
      await descargar(b.token, deA.contratoId, doc.id).expect(
        HttpStatus.NOT_FOUND,
      );
      await emitir(a.token, inexistente).expect(HttpStatus.NOT_FOUND);
      await listar(a.token, inexistente).expect(HttpStatus.NOT_FOUND);
      await descargar(a.token, deA.contratoId, inexistente).expect(
        HttpStatus.NOT_FOUND,
      );
      await emitir(a.token, 'no-es-un-uuid').expect(HttpStatus.NOT_FOUND);
      await descargar(a.token, deA.contratoId, 'no-es-un-uuid').expect(
        HttpStatus.NOT_FOUND,
      );
      // Nada se emitió para el arrendador ajeno.
      expect(await filasDe(b.arrendadorId)).toHaveLength(0);
    });

    it('un documento de otro contrato o de otro tipo (recibo) no se descarga por esta ruta (404)', async () => {
      const a = await nuevoArrendador();
      const c1 = await nuevoContrato(a);
      const c2 = await nuevoContrato(a);
      const doc1 = (await emitir(a.token, c1.contratoId).expect(201))
        .body as PazYSalvoRespuesta;
      await descargar(a.token, c2.contratoId, doc1.id).expect(
        HttpStatus.NOT_FOUND,
      );
      const pago = await crearPago(
        c1,
        hoyEnBogota().toISOString(),
        EstadoPago.APROBADO,
      );
      await request(app.getHttpServer())
        .get(`/pagos/${pago.id}/recibo`)
        .set('Authorization', `Bearer ${a.token}`)
        .expect(200);
      const filaRecibo = await prisma.documentoEmitido.findFirstOrThrow({
        where: { arrendador_id: a.arrendadorId, tipo: 'RECIBO' },
      });
      await descargar(a.token, c1.contratoId, filaRecibo.id).expect(
        HttpStatus.NOT_FOUND,
      );
      // La lista tampoco mezcla recibos.
      const lista = (await listar(a.token, c1.contratoId).expect(200))
        .body as PazYSalvoRespuesta[];
      expect(lista.map((d) => d.id)).toEqual([doc1.id]);
    });

    it('sin token es 401; con token de inquilino también (emitir, listar y descargar)', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        conInquilino: true,
      });
      const doc = (await emitir(c.token, c.contratoId).expect(201))
        .body as PazYSalvoRespuesta;
      await request(app.getHttpServer())
        .post(`/contratos/${c.contratoId}/paz-y-salvo`)
        .expect(HttpStatus.UNAUTHORIZED);
      await request(app.getHttpServer())
        .get(`/contratos/${c.contratoId}/paz-y-salvo`)
        .expect(HttpStatus.UNAUTHORIZED);
      await emitir(c.inquilinoToken, c.contratoId).expect(
        HttpStatus.UNAUTHORIZED,
      );
      await listar(c.inquilinoToken, c.contratoId).expect(
        HttpStatus.UNAUTHORIZED,
      );
      await descargar(c.inquilinoToken, c.contratoId, doc.id).expect(
        HttpStatus.UNAUTHORIZED,
      );
    });
  });

  describe('lado del inquilino', () => {
    it('el inquilino del contrato lista y descarga su paz y salvo', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        conInquilino: true,
      });
      expect(
        (await listarComoInquilino(c.inquilinoToken, c.contratoId).expect(200))
          .body,
      ).toEqual([]);
      const doc = (await emitir(c.token, c.contratoId).expect(201))
        .body as PazYSalvoRespuesta;

      const lista = (
        await listarComoInquilino(c.inquilinoToken, c.contratoId).expect(200)
      ).body as PazYSalvoRespuesta[];
      expect(lista.map((d) => d.id)).toEqual([doc.id]);
      expect(lista[0].etiqueta).toBe('PS-000001');
      expect(lista[0].url_firmada).toMatch(URL_FIRMADA);

      const uno = (
        await descargarComoInquilino(
          c.inquilinoToken,
          c.contratoId,
          doc.id,
        ).expect(200)
      ).body as PazYSalvoRespuesta;
      expect(uno.hash_sha256).toBe(doc.hash_sha256);
      const descarga = await fetch(uno.url_firmada ?? '');
      const pdf = Buffer.from(await descarga.arrayBuffer());
      expect(createHash('sha256').update(pdf).digest('hex')).toBe(
        doc.hash_sha256,
      );
      const plano = JSON.stringify([lista, uno]).replace(
        /"url_firmada":"[^"]*"/g,
        '"url_firmada":null',
      );
      // La ruta del bucket lleva el id del arrendador; el enlace de verificación ("/verificar/paz-y-salvo/…") no.
      expect(plano).not.toMatch(new RegExp('paz-y-salvo/[0-9a-f]{8}-'));
    });

    it('otro inquilino y otro arrendador reciben 404; el contrato inexistente, también', async () => {
      const a = await nuevoArrendador();
      const b = await nuevoArrendador();
      const mio = await nuevoContrato(a, { conInquilino: true });
      const ajeno = await nuevoContrato(b, { conInquilino: true });
      const doc = (await emitir(a.token, mio.contratoId).expect(201))
        .body as PazYSalvoRespuesta;

      // El inquilino de otro contrato no ve este.
      await listarComoInquilino(ajeno.inquilinoToken, mio.contratoId).expect(
        HttpStatus.NOT_FOUND,
      );
      await descargarComoInquilino(
        ajeno.inquilinoToken,
        mio.contratoId,
        doc.id,
      ).expect(HttpStatus.NOT_FOUND);
      // Su propio contrato con el documento de otro: 404.
      await descargarComoInquilino(
        ajeno.inquilinoToken,
        ajeno.contratoId,
        doc.id,
      ).expect(HttpStatus.NOT_FOUND);
      // Un arrendador (token de otro rol) no entra a las rutas del inquilino.
      await listarComoInquilino(a.token, mio.contratoId).expect(
        HttpStatus.UNAUTHORIZED,
      );
      await listarComoInquilino(
        mio.inquilinoToken,
        '00000000-0000-4000-8000-000000000000',
      ).expect(HttpStatus.NOT_FOUND);
      await descargarComoInquilino(
        mio.inquilinoToken,
        mio.contratoId,
        'no-es-un-uuid',
      ).expect(HttpStatus.NOT_FOUND);
    });

    it('un contrato sin vincular no existe para el inquilino (404) y no puede emitir', async () => {
      const c = await nuevoContrato(await nuevoArrendador(), {
        conInquilino: true,
      });
      await emitir(c.token, c.contratoId).expect(201);
      await prisma.contrato.update({
        where: { id: c.contratoId },
        data: { vinculado_en: null },
      });
      await listarComoInquilino(c.inquilinoToken, c.contratoId).expect(
        HttpStatus.NOT_FOUND,
      );
      await request(app.getHttpServer())
        .post(`/inquilino/contratos/${c.contratoId}/paz-y-salvo`)
        .set('Authorization', `Bearer ${c.inquilinoToken}`)
        .expect(HttpStatus.NOT_FOUND);
    });

    it('sin token es 401', async () => {
      const c = await nuevoContrato(await nuevoArrendador());
      await request(app.getHttpServer())
        .get(`/inquilino/contratos/${c.contratoId}/paz-y-salvo`)
        .expect(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('OpenAPI', () => {
    interface Documento {
      paths: Record<
        string,
        Record<string, { responses: Record<string, unknown> }>
      >;
    }
    it('las rutas autenticadas salen documentadas y las páginas públicas no', () => {
      const documento = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('t').build(),
      ) as unknown as Documento;
      const rutas = Object.keys(documento.paths);
      expect(
        Object.keys(documento.paths['/contratos/{id}/paz-y-salvo']),
      ).toEqual(expect.arrayContaining(['get', 'post']));
      expect(rutas).toContain('/contratos/{id}/paz-y-salvo/{documentoId}');
      expect(rutas).toContain('/inquilino/contratos/{id}/paz-y-salvo');
      expect(rutas).toContain(
        '/inquilino/contratos/{id}/paz-y-salvo/{documentoId}',
      );
      expect(rutas.some((r) => r.startsWith('/verificar'))).toBe(false);
      expect(
        Object.keys(
          documento.paths['/contratos/{id}/paz-y-salvo'].post.responses,
        ),
      ).toEqual(expect.arrayContaining(['200', '201', '401', '404', '409']));
      for (const ruta of [
        '/contratos/{id}/paz-y-salvo/{documentoId}',
        '/inquilino/contratos/{id}/paz-y-salvo',
        '/inquilino/contratos/{id}/paz-y-salvo/{documentoId}',
      ]) {
        expect(Object.keys(documento.paths[ruta].get.responses)).toEqual(
          expect.arrayContaining(['200', '401', '404']),
        );
      }
    });
  });
});
