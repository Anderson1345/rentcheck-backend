// N1-B1: recibos en PDF por pago aprobado (consecutivo por arrendador, huella SHA-256 y QR), emisión al
// aprobar, creación perezosa e idempotente, permisos y documentación OpenAPI.
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { EstadoPago, Prisma, TipoDocumentoEmitido } from '@prisma/client';
import { createHash } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { generarCodigoVerificacion } from '../src/recibo/recibo.util';
import { ReciboService } from '../src/recibo/recibo.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import { textoDelPdf } from './helpers/texto-pdf.helper';

interface ReciboRespuesta {
  numero: number;
  etiqueta: string;
  emitido_en: string;
  url_firmada: string | null;
  hash_sha256: string;
  url_verificacion: string;
}
interface FilaListaInquilino {
  pago_id: string;
  periodo: string;
  monto_centavos: number;
  recibo: {
    numero: number;
    etiqueta: string;
    emitido_en: string;
    url_firmada: string | null;
  } | null;
}
interface CuerpoError {
  statusCode: number;
  codigo: string;
}

const URL_FIRMADA = /^https:\/\/.*\.supabase\.co\/storage\/v1\/object\/sign\//;

describe('Recibos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let almacenamiento: AlmacenamientoService;
  let recibos: ReciboService;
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
    recibos = app.get(ReciboService);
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

  async function prepararArrendador() {
    contador += 1;
    const { access_token, arrendador } = await registrarArrendador(
      app,
      `Arrendadora Secreta ${contador}`,
      `recibo-${contador}@correo.com`,
    );
    const inmueble = await crearInmueble(app, access_token, `REC-${contador}`);
    const inquilino = await crearInquilino(app, access_token);
    const contrato = await crearContrato(
      app,
      access_token,
      inmueble.unidades[0].id,
      inquilino.id,
      { fecha_inicio: enDias(-100), fecha_fin: enDias(265) },
    );
    const inquilinoToken = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      `inquilino-recibo-${contador}@correo.com`,
    );
    return {
      token: access_token,
      arrendadorId: arrendador.id,
      contratoId: contrato.id,
      inquilinoToken,
    };
  }

  /** Un pago creado directo en la base (sin recibo), del mes de hace `mesesAtras` meses. */
  async function crearPago(
    base: { arrendadorId: string; contratoId: string },
    estado: EstadoPago,
    mesesAtras: number,
    montoCentavos = 1_000_000,
  ) {
    const hoy = new Date();
    return prisma.pago.create({
      data: {
        arrendador_id: base.arrendadorId,
        contrato_id: base.contratoId,
        monto_centavos: montoCentavos,
        fecha_reportada: new Date(
          Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate()),
        ),
        periodo: new Date(
          Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - mesesAtras, 1),
        ),
        estado,
      },
    });
  }

  const aprobar = (token: string, pagoId: string) =>
    request(app.getHttpServer())
      .patch(`/pagos/${pagoId}/aprobar`)
      .set('Authorization', `Bearer ${token}`);
  const pedirRecibo = (token: string, pagoId: string) =>
    request(app.getHttpServer())
      .get(`/pagos/${pagoId}/recibo`)
      .set('Authorization', `Bearer ${token}`);
  const filasDe = (arrendadorId: string) =>
    prisma.documentoEmitido.findMany({
      where: { arrendador_id: arrendadorId },
      orderBy: { numero: 'asc' },
    });
  const archivosDe = async (arrendadorId: string) =>
    (await almacenamiento.listar(`recibos/${arrendadorId}`)).filter(
      (a) => !a.esCarpeta,
    );

  describe('emisión al aprobar', () => {
    it('aprobar un pago crea su recibo número 1 (R-000001) y GET lo devuelve igual', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.PENDIENTE, 0);

      await aprobar(a.token, pago.id).expect(HttpStatus.OK);

      const filas = await filasDe(a.arrendadorId);
      expect(filas).toHaveLength(1);
      expect(filas[0].numero).toBe(1);
      expect(filas[0].tipo).toBe(TipoDocumentoEmitido.RECIBO);
      expect(filas[0].pago_id).toBe(pago.id);
      expect(filas[0].anulado_en).toBeNull();

      const respuesta = await pedirRecibo(a.token, pago.id).expect(
        HttpStatus.OK,
      );
      const recibo = respuesta.body as ReciboRespuesta;
      expect(recibo.numero).toBe(1);
      expect(recibo.etiqueta).toBe('R-000001');
      expect(recibo.hash_sha256).toBe(filas[0].hash_sha256);
      expect(recibo.hash_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(recibo.url_firmada).toMatch(URL_FIRMADA);
      expect(recibo.url_verificacion).toMatch(
        /\/verificar\/recibo\/[A-HJ-NP-Z2-9]{20}$/,
      );
      expect(Date.parse(recibo.emitido_en)).not.toBeNaN();
    });

    it('la respuesta no expone la ruta del bucket ni el código de verificación suelto', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);
      const respuesta = await pedirRecibo(a.token, pago.id).expect(
        HttpStatus.OK,
      );
      // La URL firmada lleva la ruta dentro (así firma el bucket); fuera de ella, nada de la ruta interna.
      const sinUrlFirmada = JSON.stringify({
        ...(respuesta.body as object),
        url_firmada: null,
      });
      expect(sinUrlFirmada).not.toContain('recibos/');
      expect(sinUrlFirmada).not.toContain('ruta');
      expect(Object.keys(respuesta.body as object).sort()).toEqual([
        'emitido_en',
        'etiqueta',
        'hash_sha256',
        'numero',
        'url_firmada',
        'url_verificacion',
      ]);
    });

    it('si la generación falla (almacenamiento caído), la aprobación sigue firme y GET crea el recibo después', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.PENDIENTE, 0);
      const subir = jest
        .spyOn(almacenamiento, 'subirArchivo')
        .mockRejectedValue(new Error('storage caído'));

      const aprobado = await aprobar(a.token, pago.id).expect(HttpStatus.OK);
      expect((aprobado.body as { estado: string }).estado).toBe(
        EstadoPago.APROBADO,
      );
      expect(subir).toHaveBeenCalled();
      expect(await filasDe(a.arrendadorId)).toHaveLength(0);
      expect(
        (await prisma.pago.findUniqueOrThrow({ where: { id: pago.id } }))
          .estado,
      ).toBe(EstadoPago.APROBADO);

      subir.mockRestore();
      const respuesta = await pedirRecibo(a.token, pago.id).expect(
        HttpStatus.OK,
      );
      // El intento fallido no consumió número.
      expect((respuesta.body as ReciboRespuesta).numero).toBe(1);
      expect(await filasDe(a.arrendadorId)).toHaveLength(1);
    });

    it('si falla la subida al pedir el recibo: error, ninguna fila y el siguiente intento sigue siendo el número 1', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);
      jest
        .spyOn(almacenamiento, 'subirArchivo')
        .mockRejectedValueOnce(new Error('storage caído'));

      await pedirRecibo(a.token, pago.id).expect(
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
      expect(await filasDe(a.arrendadorId)).toHaveLength(0);
      expect(await archivosDe(a.arrendadorId)).toHaveLength(0);

      const respuesta = await pedirRecibo(a.token, pago.id).expect(
        HttpStatus.OK,
      );
      expect((respuesta.body as ReciboRespuesta).numero).toBe(1);
    });

    it('si falla la fila después de subir el archivo: se borra el huérfano y no se consume número', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);
      const subir = jest.spyOn(almacenamiento, 'subirArchivo');
      const eliminar = jest.spyOn(almacenamiento, 'eliminarArchivo');
      jest
        .spyOn(recibos, 'insertarFila')
        .mockRejectedValueOnce(new Error('BD caída'));

      await pedirRecibo(a.token, pago.id).expect(
        HttpStatus.INTERNAL_SERVER_ERROR,
      );

      expect(subir).toHaveBeenCalledTimes(1);
      const rutaSubida = subir.mock.calls[0][1];
      expect(eliminar).toHaveBeenCalledWith(rutaSubida);
      expect(await archivosDe(a.arrendadorId)).toHaveLength(0);
      expect(await filasDe(a.arrendadorId)).toHaveLength(0);

      const respuesta = await pedirRecibo(a.token, pago.id).expect(
        HttpStatus.OK,
      );
      expect((respuesta.body as ReciboRespuesta).numero).toBe(1);
      expect(await archivosDe(a.arrendadorId)).toHaveLength(1);
    });
  });

  describe('consecutivo por arrendador', () => {
    it('dos recibos del mismo arrendador son 1 y 2; otro arrendador arranca en 1 (series independientes)', async () => {
      const a = await prepararArrendador();
      const b = await prepararArrendador();
      const a1 = await crearPago(a, EstadoPago.APROBADO, 0);
      const a2 = await crearPago(a, EstadoPago.APROBADO, 1);
      const b1 = await crearPago(b, EstadoPago.APROBADO, 0);

      const r1 = await pedirRecibo(a.token, a1.id).expect(HttpStatus.OK);
      const r2 = await pedirRecibo(a.token, a2.id).expect(HttpStatus.OK);
      const rb = await pedirRecibo(b.token, b1.id).expect(HttpStatus.OK);

      expect((r1.body as ReciboRespuesta).numero).toBe(1);
      expect((r2.body as ReciboRespuesta).numero).toBe(2);
      expect((r2.body as ReciboRespuesta).etiqueta).toBe('R-000002');
      expect((rb.body as ReciboRespuesta).numero).toBe(1);
    });

    it('pedir el recibo del mismo pago dos veces devuelve el mismo número, el mismo hash y la misma fecha', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);
      const primero = (
        await pedirRecibo(a.token, pago.id).expect(HttpStatus.OK)
      ).body as ReciboRespuesta;
      const segundo = (
        await pedirRecibo(a.token, pago.id).expect(HttpStatus.OK)
      ).body as ReciboRespuesta;
      expect(segundo.numero).toBe(primero.numero);
      expect(segundo.hash_sha256).toBe(primero.hash_sha256);
      expect(segundo.emitido_en).toBe(primero.emitido_en);
      expect(segundo.url_verificacion).toBe(primero.url_verificacion);
      expect(await filasDe(a.arrendadorId)).toHaveLength(1);
      expect(await archivosDe(a.arrendadorId)).toHaveLength(1);
    });

    it('si otra instancia gana el número en la base (colisión), reintenta con el siguiente sin saltos y sin huérfanos', async () => {
      const a = await prepararArrendador();
      const nuestro = await crearPago(a, EstadoPago.APROBADO, 0);
      const delOtro = await crearPago(a, EstadoPago.APROBADO, 1);
      // La escritura real de la fila (la del servicio queda reemplazada por el doble).
      const real = (datos: Prisma.DocumentoEmitidoUncheckedCreateInput) =>
        prisma.documentoEmitido.createMany({
          data: [datos],
          skipDuplicates: true,
        });
      let primera = true;
      const doble = async (
        datos: Prisma.DocumentoEmitidoUncheckedCreateInput,
      ) => {
        if (primera) {
          primera = false;
          // La otra instancia confirma el número 1 justo antes que nosotros.
          await real({
            ...datos,
            pago_id: delOtro.id,
            codigo_verificacion: generarCodigoVerificacion(),
            ruta: 'recibos/ganador-simulado.pdf',
          });
        }
        return real(datos);
      };
      jest
        .spyOn(recibos, 'insertarFila')
        .mockImplementation(doble as unknown as typeof recibos.insertarFila);

      const respuesta = await pedirRecibo(a.token, nuestro.id).expect(
        HttpStatus.OK,
      );
      expect((respuesta.body as ReciboRespuesta).numero).toBe(2);
      const filas = await filasDe(a.arrendadorId);
      expect(filas.map((f) => f.numero)).toEqual([1, 2]);
      // El intento perdedor borró su archivo: solo queda el del recibo 2.
      expect(await archivosDe(a.arrendadorId)).toHaveLength(1);
    });

    it('concurrencia real: 6 aprobaciones en paralelo dan los números 1..6 sin duplicados ni saltos', async () => {
      const a = await prepararArrendador();
      const pagos = await Promise.all(
        [0, 1, 2, 3, 4, 5].map((mes) =>
          crearPago(a, EstadoPago.PENDIENTE, mes),
        ),
      );
      const respuestas = await Promise.all(
        pagos.map((p) => aprobar(a.token, p.id)),
      );
      for (const r of respuestas) {
        expect(r.status).toBe(HttpStatus.OK);
      }
      const filas = await filasDe(a.arrendadorId);
      expect(filas.map((f) => f.numero)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(new Set(filas.map((f) => f.pago_id)).size).toBe(6);
      expect(new Set(filas.map((f) => f.codigo_verificacion)).size).toBe(6);
      // Ningún archivo huérfano: uno por fila.
      expect(await archivosDe(a.arrendadorId)).toHaveLength(6);
    });

    it('concurrencia real: 6 pedidos en paralelo de pagos antiguos dan 1..6, y 5 pedidos del MISMO pago crean uno solo', async () => {
      const a = await prepararArrendador();
      const pagos = await Promise.all(
        [0, 1, 2, 3, 4, 5].map((mes) => crearPago(a, EstadoPago.APROBADO, mes)),
      );
      const respuestas = await Promise.all(
        pagos.map((p) => pedirRecibo(a.token, p.id)),
      );
      for (const r of respuestas) {
        expect(r.status).toBe(HttpStatus.OK);
      }
      expect(
        respuestas.map((r) => (r.body as ReciboRespuesta).numero).sort(),
      ).toEqual([1, 2, 3, 4, 5, 6]);

      const otro = await crearPago(a, EstadoPago.APROBADO, 6);
      const mismas = await Promise.all(
        [1, 2, 3, 4, 5].map(() => pedirRecibo(a.token, otro.id)),
      );
      const numeros = new Set(
        mismas.map((r) => (r.body as ReciboRespuesta).numero),
      );
      const huellas = new Set(
        mismas.map((r) => (r.body as ReciboRespuesta).hash_sha256),
      );
      expect(numeros.size).toBe(1);
      expect(huellas.size).toBe(1);
      expect([...numeros][0]).toBe(7);

      const filas = await filasDe(a.arrendadorId);
      expect(filas.map((f) => f.numero)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(await archivosDe(a.arrendadorId)).toHaveLength(7);
    });
  });

  describe('huella y contenido del PDF', () => {
    it('el hash devuelto es el SHA-256 del PDF descargado de la URL firmada, y el PDF trae el número y el QR', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0, 2_500_000);
      const recibo = (await pedirRecibo(a.token, pago.id).expect(HttpStatus.OK))
        .body as ReciboRespuesta;

      const descarga = await fetch(recibo.url_firmada ?? '');
      expect(descarga.status).toBe(200);
      const pdf = Buffer.from(await descarga.arrayBuffer());
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(createHash('sha256').update(pdf).digest('hex')).toBe(
        recibo.hash_sha256,
      );

      const texto = textoDelPdf(pdf);
      expect(texto).toContain('R-000001');
      expect(texto).toContain('$25.000');
      expect(texto).toContain(recibo.url_verificacion);
      // Lo que NO debe llevar: referencia de pago ni cédula.
      expect(texto).not.toMatch(/REF-[0-9A-Z]{5}-[0-9A-Z]{5}/);
      const contrato = await prisma.contrato.findUniqueOrThrow({
        where: { id: a.contratoId },
        select: { inquilino_cedula: true, inquilino_nombre: true },
      });
      expect(texto).not.toContain(contrato.inquilino_cedula);
      expect(texto).toContain(contrato.inquilino_nombre);
    });

    it('la ruta del archivo es del servidor, la fila guarda hash y no se sobrescribe nada', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);
      await pedirRecibo(a.token, pago.id).expect(HttpStatus.OK);
      await pedirRecibo(a.token, pago.id).expect(HttpStatus.OK);
      const [fila] = await filasDe(a.arrendadorId);
      expect(fila.ruta).toMatch(
        new RegExp(
          `^recibos/${a.arrendadorId}/recibo-000001-[0-9a-f]{10}\\.pdf$`,
        ),
      );
      expect(fila.ruta).toContain(fila.hash_sha256.slice(0, 10));
      expect(fila.fecha_corte).toBeNull();
    });
  });

  describe('permisos del arrendador', () => {
    it('un pago PENDIENTE o RECHAZADO responde 409 PAGO_NO_APROBADO', async () => {
      const a = await prepararArrendador();
      const pendiente = await crearPago(a, EstadoPago.PENDIENTE, 0);
      const rechazado = await crearPago(a, EstadoPago.RECHAZADO, 1);
      const reemplazado = await crearPago(a, EstadoPago.REEMPLAZADO, 2);
      for (const pago of [pendiente, rechazado, reemplazado]) {
        const r = await pedirRecibo(a.token, pago.id).expect(
          HttpStatus.CONFLICT,
        );
        expect((r.body as CuerpoError).codigo).toBe('PAGO_NO_APROBADO');
      }
      expect(await filasDe(a.arrendadorId)).toHaveLength(0);
    });

    it('un pago de otro arrendador, uno inexistente o un id inválido responden 404', async () => {
      const a = await prepararArrendador();
      const b = await prepararArrendador();
      const ajeno = await crearPago(b, EstadoPago.APROBADO, 0);
      await pedirRecibo(a.token, ajeno.id).expect(HttpStatus.NOT_FOUND);
      await pedirRecibo(a.token, '00000000-0000-4000-8000-000000000000').expect(
        HttpStatus.NOT_FOUND,
      );
      await pedirRecibo(a.token, 'no-es-un-uuid').expect(HttpStatus.NOT_FOUND);
      expect(await filasDe(b.arrendadorId)).toHaveLength(0);
    });

    it('sin token es 401 y con token de inquilino también', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);
      await request(app.getHttpServer())
        .get(`/pagos/${pago.id}/recibo`)
        .expect(HttpStatus.UNAUTHORIZED);
      await pedirRecibo(a.inquilinoToken, pago.id).expect(
        HttpStatus.UNAUTHORIZED,
      );
    });

    it('un pago aprobado antes de esta entrega (sin recibo) se emite al pedirlo', async () => {
      const a = await prepararArrendador();
      const antiguo = await crearPago(a, EstadoPago.APROBADO, 3);
      expect(await filasDe(a.arrendadorId)).toHaveLength(0);
      const r = await pedirRecibo(a.token, antiguo.id).expect(HttpStatus.OK);
      expect((r.body as ReciboRespuesta).numero).toBe(1);
      expect(await filasDe(a.arrendadorId)).toHaveLength(1);
    });
  });

  describe('lado del inquilino', () => {
    const listar = (token: string, contratoId: string) =>
      request(app.getHttpServer())
        .get(`/inquilino/contratos/${contratoId}/recibos`)
        .set('Authorization', `Bearer ${token}`);
    const pedir = (token: string, contratoId: string, pagoId: string) =>
      request(app.getHttpServer())
        .get(`/inquilino/contratos/${contratoId}/pagos/${pagoId}/recibo`)
        .set('Authorization', `Bearer ${token}`);

    it('lista solo sus pagos APROBADOS, con recibo null si aún no existe', async () => {
      const a = await prepararArrendador();
      const aprobado = await crearPago(a, EstadoPago.APROBADO, 0);
      await crearPago(a, EstadoPago.PENDIENTE, 1);
      await crearPago(a, EstadoPago.RECHAZADO, 2);
      await crearPago(a, EstadoPago.REEMPLAZADO, 3);

      const r = await listar(a.inquilinoToken, a.contratoId).expect(
        HttpStatus.OK,
      );
      const filas = r.body as FilaListaInquilino[];
      expect(filas).toHaveLength(1);
      expect(filas[0].pago_id).toBe(aprobado.id);
      expect(filas[0].monto_centavos).toBe(1_000_000);
      expect(Date.parse(filas[0].periodo)).not.toBeNaN();
      expect(filas[0].recibo).toBeNull();
    });

    it('pedir uno lo crea (idempotente) y la lista ya lo trae con su URL firmada', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);

      const primero = (
        await pedir(a.inquilinoToken, a.contratoId, pago.id).expect(
          HttpStatus.OK,
        )
      ).body as ReciboRespuesta;
      const segundo = (
        await pedir(a.inquilinoToken, a.contratoId, pago.id).expect(
          HttpStatus.OK,
        )
      ).body as ReciboRespuesta;
      expect(primero.numero).toBe(1);
      expect(primero.etiqueta).toBe('R-000001');
      expect(segundo.hash_sha256).toBe(primero.hash_sha256);
      expect(primero.url_firmada).toMatch(URL_FIRMADA);

      const lista = (
        await listar(a.inquilinoToken, a.contratoId).expect(HttpStatus.OK)
      ).body as FilaListaInquilino[];
      expect(lista[0].recibo?.numero).toBe(1);
      expect(lista[0].recibo?.url_firmada).toMatch(URL_FIRMADA);
      expect(
        JSON.stringify(
          lista.map((f) => ({
            ...f,
            recibo: { ...f.recibo, url_firmada: null },
          })),
        ),
      ).not.toContain('recibos/');
      expect(await filasDe(a.arrendadorId)).toHaveLength(1);
    });

    it('PS-B2: las dos listas traen el recibo igual al individual (huella y enlace), sin emitir y con una sola consulta', async () => {
      const a = await prepararArrendador();
      const pago = await crearPago(a, EstadoPago.APROBADO, 0);
      const otro = await crearPago(a, EstadoPago.APROBADO, 1);
      const sinRecibo = await crearPago(a, EstadoPago.APROBADO, 2);
      const sinUrl = (r: unknown) => ({
        ...(r as ReciboRespuesta),
        url_firmada: null,
      });
      const individuales = new Map<string, unknown>();
      for (const { id } of [pago, otro]) {
        const r = await pedirRecibo(a.token, id).expect(HttpStatus.OK);
        individuales.set(id, sinUrl(r.body));
      }

      // Cada módulo tiene su PrismaService: se espía el de los recibos.
      const { prisma: servicioPrisma } = recibos as unknown as {
        prisma: PrismaService;
      };
      const consultas = [
        jest.spyOn(servicioPrisma.pago, 'findMany'),
        jest.spyOn(servicioPrisma.documentoEmitido, 'findUnique'),
        jest.spyOn(servicioPrisma.documentoEmitido, 'findFirst'),
      ];
      const delArrendador = await request(app.getHttpServer())
        .get(`/contratos/${a.contratoId}/recibos`)
        .set('Authorization', `Bearer ${a.token}`)
        .expect(HttpStatus.OK);
      expect(consultas.map((c) => c.mock.calls.length)).toEqual([1, 0, 0]);
      const delInquilino = await listar(a.inquilinoToken, a.contratoId).expect(
        HttpStatus.OK,
      );
      for (const { body } of [delArrendador, delInquilino]) {
        const filas = body as FilaListaInquilino[];
        expect(filas).toHaveLength(3);
        for (const fila of filas) {
          if (fila.pago_id === sinRecibo.id) expect(fila.recibo).toBeNull();
          else
            expect(sinUrl(fila.recibo)).toEqual(individuales.get(fila.pago_id));
        }
      }
      expect(await filasDe(a.arrendadorId)).toHaveLength(2);
    });

    it('un contrato ajeno o inexistente responde 404; un pago de otro contrato también', async () => {
      const a = await prepararArrendador();
      const b = await prepararArrendador();
      const pagoDeB = await crearPago(b, EstadoPago.APROBADO, 0);
      const propio = await crearPago(a, EstadoPago.APROBADO, 0);

      await listar(a.inquilinoToken, b.contratoId).expect(HttpStatus.NOT_FOUND);
      await pedir(a.inquilinoToken, b.contratoId, pagoDeB.id).expect(
        HttpStatus.NOT_FOUND,
      );
      // Su contrato, pero el pago es de otro contrato.
      await pedir(a.inquilinoToken, a.contratoId, pagoDeB.id).expect(
        HttpStatus.NOT_FOUND,
      );
      await listar(
        a.inquilinoToken,
        '00000000-0000-4000-8000-000000000000',
      ).expect(HttpStatus.NOT_FOUND);
      // Con su contrato y su pago sí.
      await pedir(a.inquilinoToken, a.contratoId, propio.id).expect(
        HttpStatus.OK,
      );
      expect(await filasDe(b.arrendadorId)).toHaveLength(0);
    });

    it('un pago propio sin aprobar responde 409 PAGO_NO_APROBADO', async () => {
      const a = await prepararArrendador();
      const pendiente = await crearPago(a, EstadoPago.PENDIENTE, 0);
      const r = await pedir(
        a.inquilinoToken,
        a.contratoId,
        pendiente.id,
      ).expect(HttpStatus.CONFLICT);
      expect((r.body as CuerpoError).codigo).toBe('PAGO_NO_APROBADO');
    });

    it('un contrato sin vincular no existe para el inquilino (404)', async () => {
      const a = await prepararArrendador();
      await prisma.contrato.update({
        where: { id: a.contratoId },
        data: { vinculado_en: null },
      });
      await listar(a.inquilinoToken, a.contratoId).expect(HttpStatus.NOT_FOUND);
    });

    it('sin token es 401 y con token de arrendador también', async () => {
      const a = await prepararArrendador();
      await request(app.getHttpServer())
        .get(`/inquilino/contratos/${a.contratoId}/recibos`)
        .expect(HttpStatus.UNAUTHORIZED);
      await listar(a.token, a.contratoId).expect(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('OpenAPI', () => {
    interface Documento {
      paths: Record<
        string,
        Record<string, { responses: Record<string, unknown> }>
      >;
    }
    it('las rutas autenticadas salen en la documentación y la página pública no', () => {
      const documento = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('t').build(),
      ) as unknown as Documento;
      const rutas = Object.keys(documento.paths);
      expect(rutas).toContain('/pagos/{id}/recibo');
      expect(rutas).toContain('/inquilino/contratos/{id}/recibos');
      expect(rutas).toContain(
        '/inquilino/contratos/{id}/pagos/{pagoId}/recibo',
      );
      expect(rutas.some((r) => r.startsWith('/verificar'))).toBe(false);
      for (const ruta of [
        '/pagos/{id}/recibo',
        '/inquilino/contratos/{id}/recibos',
        '/inquilino/contratos/{id}/pagos/{pagoId}/recibo',
      ]) {
        const operacion = documento.paths[ruta].get;
        expect(Object.keys(operacion.responses)).toEqual(
          expect.arrayContaining(['200', '401', '404']),
        );
      }
      expect(
        Object.keys(documento.paths['/pagos/{id}/recibo'].get.responses),
      ).toContain('409');
    });
  });
});
