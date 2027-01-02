// Datos que le faltaban a la app v5 (IA2-BV5 F4): forma y aislamiento de cada endpoint.
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { archivoDePrueba } from './helpers/archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias, hoyDePrueba } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface Lado {
  token: string;
  arrendadorId: string;
  inmuebleId: string;
  unidadId: string;
  contratoId: string;
  inquilinoId: string;
  tokenInquilino: string;
}

describe('Datos para la app v5 (e2e, IA2-BV5 F4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let almacenamiento: AlmacenamientoService;
  let a: Lado;
  let b: Lado;

  const get = (token: string, ruta: string) =>
    request(app.getHttpServer())
      .get(ruta)
      .set('Authorization', `Bearer ${token}`);
  const borrarPortada = (token: string, id: string) =>
    request(app.getHttpServer())
      .delete(`/inmuebles/${id}/foto-portada`)
      .set('Authorization', `Bearer ${token}`);
  const subir = (token: string, ruta: string) =>
    request(app.getHttpServer())
      .post(ruta)
      .set('Authorization', `Bearer ${token}`)
      .attach('foto', archivoDePrueba('png'), {
        filename: 'f.png',
        contentType: 'image/png',
      })
      .expect(200);

  async function crearLado(nombre: string): Promise<Lado> {
    const sufijo = randomUUID().slice(0, 8);
    const cuenta = await registrarArrendador(
      app,
      nombre,
      `v5-${sufijo}@correo.com`,
    );
    const token = cuenta.access_token;
    const inmueble = await crearInmueble(app, token, `V5-${sufijo}`);
    const ficha = await crearInquilino(app, token);
    const contrato = await crearContrato(
      app,
      token,
      inmueble.unidades[0].id,
      ficha.id,
      { fecha_inicio: enDias(-90) },
    );
    return {
      token,
      arrendadorId: cuenta.arrendador.id,
      inmuebleId: inmueble.id,
      unidadId: inmueble.unidades[0].id,
      contratoId: contrato.id,
      inquilinoId: ficha.id,
      tokenInquilino: await autenticarInquilino(
        app,
        contrato.codigo_acceso!.codigo,
        `v5-i-${sufijo}@correo.com`,
      ),
    };
  }
  const pago = (
    de: Lado,
    estado: 'APROBADO' | 'PENDIENTE',
    contratoId = de.contratoId,
  ) =>
    prisma.pago.create({
      data: {
        arrendador_id: de.arrendadorId,
        contrato_id: contratoId,
        monto_centavos: 1_000,
        fecha_reportada: new Date(enDias(0)),
        periodo: new Date(`${enDias(0).slice(0, 7)}-01`),
        estado,
      },
    });

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService, { strict: false });
    almacenamiento = app.get(AlmacenamientoService, { strict: false });
    await limpiarBd(prisma);
    a = await crearLado('Arrendador A');
    b = await crearLado('Arrendador B');
  }, 120_000);

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app?.close());

  describe('G-2: foto de la unidad en el contrato del inquilino', () => {
    const unidad = async (de: Lado) =>
      (
        (
          await get(
            de.tokenInquilino,
            `/inquilino/contratos/${de.contratoId}`,
          ).expect(200)
        ).body as { unidad: Record<string, unknown> }
      ).unidad;

    it('id, nombre, tipo y foto (null sin foto, firmada con foto); nunca la ruta ni otro dato', async () => {
      expect(await unidad(a)).toEqual({
        id: a.unidadId,
        nombre: expect.any(String) as string,
        tipo: 'APARTAMENTO',
        foto_principal_url: null,
      });
      await subir(
        a.token,
        `/inmuebles/${a.inmuebleId}/unidades/${a.unidadId}/foto-principal`,
      );
      expect(await unidad(a)).toEqual({
        id: a.unidadId,
        nombre: expect.any(String) as string,
        tipo: 'APARTAMENTO',
        foto_principal_url: expect.stringMatching(/^https?:.*token=/) as string,
      });
    });

    it('una ruta de otra unidad no se firma, y el contrato ajeno es 404', async () => {
      const { foto_principal_url } = await prisma.unidad.findUniqueOrThrow({
        where: { id: a.unidadId },
      });
      await prisma.unidad.update({
        where: { id: b.unidadId },
        data: { foto_principal_url },
      });
      expect((await unidad(b)).foto_principal_url).toBeNull();
      await get(
        b.tokenInquilino,
        `/inquilino/contratos/${a.contratoId}`,
      ).expect(404);
    });
  });

  describe('G-3: vista previa del primer cobro', () => {
    const ruta = '/contratos/vista-previa-primer-cobro';
    const vista = (token: string, q: Record<string, string | number>) =>
      get(token, ruta).query(q);
    const anio = hoyDePrueba().getUTCFullYear() - 1;
    const dia = Number(enDias(10).slice(8));

    it.each([
      ['día 31 en febrero', `${anio}-02-10`, enDias(335), 31],
      ['día 31 en un mes de 30', `${anio}-04-01`, enDias(335), 31],
      ['inicio igual al día de pago', `${anio}-03-15`, enDias(335), 15],
      ['inicio posterior al día de pago', `${anio}-03-16`, enDias(335), 15],
      ['cruce de año', `${anio - 1}-12-20`, enDias(335), 5],
      [
        'contrato más corto que su primer día de pago',
        enDias(0),
        enDias(3),
        dia,
      ],
    ])(
      '%s: igual al primer período del contrato real',
      async (_n, fecha_inicio, fecha_fin, dia_pago) => {
        const datos = {
          fecha_inicio,
          fecha_fin,
          dia_pago,
          canon_centavos: 1_234_500,
        };
        const previa = await vista(a.token, datos).expect(200);
        const inmueble = await crearInmueble(
          app,
          a.token,
          `V5-${randomUUID().slice(0, 8)}`,
        );
        const contrato = await crearContrato(
          app,
          a.token,
          inmueble.unidades[0].id,
          a.inquilinoId,
          datos,
        );
        const cuenta = await get(
          a.token,
          `/contratos/${contrato.id}/estado-cuenta`,
        ).expect(200);
        const [primero] = (
          cuenta.body as {
            periodos: {
              periodo: string;
              fechaLimite: string;
              canonVigenteCentavos: number;
            }[];
          }
        ).periodos;
        expect(previa.body).toEqual({
          periodo: primero.periodo,
          fecha_limite: primero.fechaLimite,
          monto_centavos: primero.canonVigenteCentavos,
        });
      },
    );

    it('valida como POST /contratos y es solo del arrendador', async () => {
      const bueno = {
        fecha_inicio: enDias(5),
        fecha_fin: enDias(300),
        dia_pago: 5,
        canon_centavos: 100,
      };
      await vista(a.token, bueno).expect(200);
      for (const malo of [
        { dia_pago: 32 },
        { dia_pago: 0 },
        { canon_centavos: 0 },
        { canon_centavos: 1.5 },
        { fecha_inicio: 'ayer' },
        { fecha_fin: enDias(5) },
      ]) {
        await vista(a.token, { ...bueno, ...malo }).expect(400);
      }
      await get(a.token, ruta).expect(400);
      await vista(a.tokenInquilino, bueno).expect(401);
      await request(app.getHttpServer()).get(ruta).query(bueno).expect(401);
    });
  });

  it('G-9: el teléfono del moroso es la copia del contrato, no el perfil global', async () => {
    await prisma.inquilino.update({
      where: { id: a.inquilinoId },
      data: { telefono: '3119999999' },
    });
    const { inquilino_telefono } = await prisma.contrato.findUniqueOrThrow({
      where: { id: a.contratoId },
    });
    const r = await get(a.token, '/arrendadores/panel').expect(200);
    const { morosos } = r.body as {
      morosos: { contrato_id: string; telefono: string }[];
    };
    expect(morosos.find((m) => m.contrato_id === a.contratoId)?.telefono).toBe(
      inquilino_telefono,
    );
    const texto = JSON.stringify(r.body);
    expect(texto).not.toContain('3119999999');
    expect(texto).not.toContain(b.contratoId);
  });

  describe('G-13: pagos y recibos de un contrato (arrendador)', () => {
    let aprobado: string;
    let pendiente: string;
    let ajeno: string;
    beforeAll(async () => {
      aprobado = (await pago(a, 'APROBADO')).id;
      pendiente = (await pago(a, 'PENDIENTE')).id;
      ajeno = (await pago(b, 'APROBADO')).id;
      const otro = await prisma.contrato.findFirstOrThrow({
        where: { arrendador_id: a.arrendadorId, id: { not: a.contratoId } },
      });
      await pago(a, 'APROBADO', otro.id);
    });
    const ids = (r: { body: unknown }) =>
      (r.body as { id: string }[]).map((p) => p.id).sort();

    it('GET /pagos?contratoId= solo trae los de ese contrato, también con estado; sin él, todos', async () => {
      const con = `/pagos?contratoId=${a.contratoId}`;
      expect(ids(await get(a.token, con).expect(200))).toEqual(
        [aprobado, pendiente].sort(),
      );
      expect(
        ids(await get(a.token, `${con}&estado=PENDIENTE`).expect(200)),
      ).toEqual([pendiente]);
      expect(ids(await get(a.token, '/pagos').expect(200))).toHaveLength(3);
      await get(a.token, '/pagos?contratoId=no-es-id').expect(400);
      for (const id of [b.contratoId, randomUUID()]) {
        await get(a.token, `/pagos?contratoId=${id}`).expect(404);
      }
    });

    it('GET /contratos/:id/recibos: igual al del inquilino, sin emitir nada; ajeno 404', async () => {
      const antes = await prisma.documentoEmitido.count();
      const suyo = await get(a.token, `/contratos/${a.contratoId}/recibos`);
      expect(suyo.status).toBe(200);
      expect(suyo.body).toEqual([
        {
          pago_id: aprobado,
          periodo: `${enDias(0).slice(0, 7)}-01T00:00:00.000Z`,
          concepto: 'CANON',
          monto_centavos: 1_000,
          es_de_prueba: false,
          recibo: null,
        },
      ]);
      expect(suyo.body).toEqual(
        (
          await get(
            a.tokenInquilino,
            `/inquilino/contratos/${a.contratoId}/recibos`,
          ).expect(200)
        ).body,
      );
      expect(await prisma.documentoEmitido.count()).toBe(antes);
      expect(JSON.stringify(suyo.body)).not.toContain(ajeno);
      for (const id of [b.contratoId, randomUUID()]) {
        await get(a.token, `/contratos/${id}/recibos`).expect(404);
      }
      await get(a.tokenInquilino, `/contratos/${a.contratoId}/recibos`).expect(
        401,
      );
    });
  });

  describe('G-16: quitar la foto de portada', () => {
    const ruta = async (id: string) =>
      (await prisma.inmueble.findUniqueOrThrow({ where: { id } }))
        .foto_portada_ruta;

    it('primero la base y después el archivo propio; idempotente', async () => {
      const conFoto = await subir(
        a.token,
        `/inmuebles/${a.inmuebleId}/foto-portada`,
      );
      const guardada = await ruta(a.inmuebleId);
      let enBaseAlBorrar: string | null | undefined;
      const eliminar = jest
        .spyOn(almacenamiento, 'eliminarArchivo')
        .mockImplementation(async () => {
          enBaseAlBorrar = await ruta(a.inmuebleId);
        });
      const r = await borrarPortada(a.token, a.inmuebleId).expect(200);
      expect(Object.keys(r.body as object).sort()).toEqual(
        Object.keys(conFoto.body as object).sort(),
      );
      expect(r.body).toMatchObject({
        id: a.inmuebleId,
        foto_portada_url: null,
      });
      expect(eliminar.mock.calls).toEqual([[guardada]]);
      expect(enBaseAlBorrar).toBeNull();
      await borrarPortada(a.token, a.inmuebleId).expect(200);
      expect(eliminar).toHaveBeenCalledTimes(1);
    });

    it('una ruta heredada se quita de la base sin tocar el archivo; si el bucket falla, responde igual', async () => {
      const eliminar = jest
        .spyOn(almacenamiento, 'eliminarArchivo')
        .mockRejectedValue(new Error('caído'));
      for (const [valor, veces] of [
        ['contratos/otro/contrato.pdf', 0],
        [`inmuebles/${a.inmuebleId}/portada.png`, 1],
      ] as const) {
        await prisma.inmueble.update({
          where: { id: a.inmuebleId },
          data: { foto_portada_ruta: valor },
        });
        await borrarPortada(a.token, a.inmuebleId).expect(200);
        expect(eliminar).toHaveBeenCalledTimes(veces);
        expect(await ruta(a.inmuebleId)).toBeNull();
      }
    });

    it('lo ajeno es 404 y no cambia', async () => {
      const valor = `inmuebles/${b.inmuebleId}/portada.png`;
      await prisma.inmueble.update({
        where: { id: b.inmuebleId },
        data: { foto_portada_ruta: valor },
      });
      const eliminar = jest.spyOn(almacenamiento, 'eliminarArchivo');
      await borrarPortada(a.token, b.inmuebleId).expect(404);
      await borrarPortada(a.token, randomUUID()).expect(404);
      await borrarPortada(a.tokenInquilino, a.inmuebleId).expect(401);
      expect(await ruta(b.inmuebleId)).toBe(valor);
      expect(eliminar).not.toHaveBeenCalled();
    });
  });

  it('OpenAPI documenta lo nuevo', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('t').build(),
    ) as unknown as {
      paths: Record<string, object>;
      components: { schemas: Record<string, { properties: object }> };
    };
    expect(doc.paths).toHaveProperty([
      '/contratos/vista-previa-primer-cobro',
      'get',
    ]);
    expect(doc.paths).toHaveProperty(['/contratos/{id}/recibos', 'get']);
    expect(doc.paths).toHaveProperty([
      '/inmuebles/{id}/foto-portada',
      'delete',
    ]);
    for (const [esquema, campos] of [
      [
        'VistaPreviaPrimerCobroDto',
        ['periodo', 'fecha_limite', 'monto_centavos'],
      ],
      ['UnidadDeContratoDto', ['id', 'foto_principal_url']],
      ['MorosoPanelDto', ['telefono', 'periodos_detalle']],
      ['PeriodoMorosoPanelDto', ['periodo', 'estado', 'saldo_centavos']],
      ['InmueblePanelDto', ['meses']],
      ['UnidadOcupacionPanelDto', ['libre_desde']],
    ] as const) {
      expect(Object.keys(doc.components.schemas[esquema].properties)).toEqual(
        expect.arrayContaining([...campos]),
      );
    }
  });
});
