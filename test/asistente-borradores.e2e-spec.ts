// Borradores del asistente (IA2-B2) por HTTP y contra la base real: una llamada al modelo y ninguna escritura.
import { INestApplication, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import type { RespuestaAsistente } from '../src/asistente/asistente.service';
import { configurarApp } from '../src/configurar-app';
import { CanalIaFalso } from '../src/ia/canal-falso';
import { CANAL_IA } from '../src/ia/ia.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias, hoyDePrueba } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const FRASE =
  'Arriéndale el 302 a Laura por 1.200.000 desde el 1 de enero, un año, paga el 5';
const anio = hoyDePrueba().getUTCFullYear() + 1;

describe('Borradores del asistente (e2e, IA2-B2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let canal: CanalIaFalso;
  let token: string;
  let tokenAjeno: string;
  let tokenInquilino: string;
  let unidadId: string;
  let contratoId: string;
  let unidadOcupadaId: string;
  const proveedor = process.env.IA_PROVEEDOR;

  const usa = (herramienta: string, parametros: object) =>
    canal.configurar('asistente-paso', {
      tipo: 'USAR_HERRAMIENTA',
      herramienta,
      parametros,
    });
  const enviar = async (mensaje: string, de = token, historial?: object[]) =>
    (
      await request(app.getHttpServer())
        .post('/asistente/mensaje')
        .set('Authorization', `Bearer ${de}`)
        .send({ mensaje, ...(historial ? { historial } : {}) })
        .expect(200)
    ).body as RespuestaAsistente;

  /** Filas de TODAS las tablas menos el registro de uso de IA (metadatos de la cuota). */
  async function contarFilas(): Promise<Record<string, number>> {
    const tablas = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
    const filas: Record<string, number> = {};
    for (const { tablename } of tablas) {
      if (/^(usoia|uso_ia|_prisma_migrations)$/i.test(tablename)) continue;
      const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM "${tablename}"`,
      );
      filas[tablename] = n;
    }
    return filas;
  }

  beforeAll(async () => {
    process.env.IA_PROVEEDOR = 'falso';
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService, { strict: false });
    canal = app.get<CanalIaFalso>(CANAL_IA, { strict: false });
    await limpiarBd(prisma);
    const cuenta = async (nombre: string) =>
      (
        await registrarArrendador(
          app,
          nombre,
          `bo-${randomUUID().slice(0, 8)}@correo.com`,
        )
      ).access_token;
    token = await cuenta('Dueña');
    tokenAjeno = await cuenta('Ajeno');
    const libre = await crearInmueble(app, token, 'BO-1');
    unidadId = libre.unidades[0].id;
    const ocupado = await crearInmueble(app, token, 'BO-2');
    unidadOcupadaId = ocupado.unidades[0].id;
    await prisma.unidad.update({
      where: { id: unidadId },
      data: { nombre: 'Apto 302' },
    });
    await prisma.unidad.update({
      where: { id: unidadOcupadaId },
      data: { nombre: 'Apto 402' },
    });
    const ficha = await crearInquilino(app, token);
    const contrato = await crearContrato(
      app,
      token,
      unidadOcupadaId,
      ficha.id,
      // Más de un año: cubre el próximo 1 de enero sea cual sea el día en que corra la prueba.
      { fecha_inicio: enDias(-90), fecha_fin: enDias(400) },
    );
    contratoId = contrato.id;
    tokenInquilino = await autenticarInquilino(
      app,
      contrato.codigo_acceso!.codigo,
      `bo-i-${randomUUID().slice(0, 8)}@correo.com`,
    );
  }, 120_000);

  beforeEach(() => canal.reiniciar());

  afterAll(async () => {
    await app?.close();
    if (proveedor === undefined) delete process.env.IA_PROVEEDOR;
    else process.env.IA_PROVEEDOR = proveedor;
  });

  const PARAMETROS = {
    unidad: '302',
    inquilino: 'Laura',
    canon_pesos: '1200000',
    fecha_inicio: `${anio}-01-01`,
    duracion_meses: '12',
    dia_pago: '5',
  };

  it('CRITERIO 1: la frase devuelve el borrador con UNA llamada y la base queda igual', async () => {
    usa('preparar_contrato', PARAMETROS);
    const antes = await contarFilas();
    expect(Object.keys(antes).length).toBeGreaterThan(10);
    const r = await enviar(FRASE);
    expect(canal.llamadas).toHaveLength(1);
    expect(await contarFilas()).toEqual(antes);
    expect(r.borrador).toMatchObject({
      tipo: 'CONTRATO',
      datos: {
        unidad_id: unidadId,
        unidad: 'Apto 302',
        plantilla: 'VIVIENDA_URBANA_LEY_820',
        inquilino_nombre: 'Laura',
        canon_centavos: 120_000_000,
        dia_pago: 5,
        fecha_inicio: `${anio}-01-01`,
        fecha_fin: `${anio}-12-31`,
        duracion_meses: 12,
      },
      primer_cobro: { monto_centavos: 120_000_000 },
      faltantes: [
        'FORMA_PAGO',
        'INQUILINO_CEDULA',
        'INQUILINO_TELEFONO',
        'DATOS_RECAUDO',
      ],
      opciones_unidad: [],
    });
    expect(r.respuesta).toContain('$1.200.000');
    expect(r).toMatchObject({
      acciones: [],
      herramientas_usadas: ['preparar_contrato'],
      tarjetas: [],
      fuentes_legales: [],
      emergencia: false,
    });
  });

  it('CRITERIO 2: un canon que la persona no escribió no llega al borrador', async () => {
    usa('preparar_contrato', { ...PARAMETROS, canon_pesos: '1350000' });
    // Otro texto: el mismo mensaje saldría del caché del paso del modelo.
    const r = await enviar(`${FRASE}, porfa`);
    expect(r.borrador).toMatchObject({
      datos: { canon_centavos: null },
      primer_cobro: null,
    });
    expect(JSON.stringify(r)).not.toMatch(/1\.?350\.?000/);
  });

  it('la unidad ocupada avisa desde cuándo queda libre', async () => {
    usa('preparar_contrato', { ...PARAMETROS, unidad: '402' });
    const r = await enviar(FRASE.replace('302', '402'));
    expect(r.borrador).toMatchObject({
      datos: { unidad_id: unidadOcupadaId },
      avisos: expect.arrayContaining([
        expect.objectContaining({ codigo: 'UNIDAD_OCUPADA' }),
      ]) as unknown,
    });
  });

  it('una unidad ajena no existe, ni por nombre ni por id', async () => {
    for (const unidad of ['302', unidadId]) {
      usa('preparar_contrato', { ...PARAMETROS, unidad });
      const r = await enviar(`${FRASE} (${unidad})`, tokenAjeno);
      expect(r.borrador).toMatchObject({
        datos: { unidad_id: null },
        opciones_unidad: [],
      });
      expect(JSON.stringify(r.borrador)).not.toContain(unidadId);
    }
  });

  it('CRITERIO 4: la cédula del mensaje no llega al modelo, la respuesta ni los logs', async () => {
    const espias = (['log', 'warn', 'error', 'debug'] as const).map((n) =>
      jest.spyOn(Logger.prototype, n).mockImplementation(() => undefined),
    );
    usa('preparar_contrato', { ...PARAMETROS, inquilino: 'Laura 52123456' });
    const r = await enviar(
      `${FRASE}. Su cédula es 52.123.456, cel 300 123 4567, laura@correo.com. Cédula 52123456`,
    );
    const registros = JSON.stringify(espias.map((e) => e.mock.calls));
    espias.forEach((e) => e.mockRestore());
    const visto =
      JSON.stringify(r) + JSON.stringify(canal.llamadas) + registros;
    expect(visto).not.toMatch(/52\.?123\.?456|300 ?123 ?4567|laura@/);
    expect(r.borrador).toMatchObject({ datos: { inquilino_nombre: 'Laura' } });
  });

  it('un INQUILINO no puede preparar un contrato', async () => {
    usa('preparar_contrato', PARAMETROS);
    const r = await enviar(FRASE, tokenInquilino);
    expect(r).toMatchObject({ borrador: null, herramientas_usadas: [] });
  });

  it('cobros y arreglo: una llamada, datos propios y ninguna escritura', async () => {
    const antes = await contarFilas();
    usa('preparar_cobros', {});
    const cobro = await enviar('cóbrale a todos');
    expect(canal.llamadas).toHaveLength(1);
    expect(cobro.borrador).toMatchObject({
      tipo: 'COBROS',
      contratos: [{ contrato_id: contratoId, unidad: 'Apto 402' }],
      omitidos: 0,
    });
    expect(JSON.stringify(cobro)).not.toContain('3009876543');
    const ajeno = await enviar('cóbrale a todos', tokenAjeno);
    expect(ajeno.borrador).toBeNull();
    expect(ajeno.respuesta).toMatch(/nadie te debe/);

    canal.reiniciar();
    usa('preparar_arreglo', { descripcion: 'huele a gas', urgencia: 'BAJO' });
    const arreglo = await enviar('huele a gas en la cocina', tokenInquilino);
    expect(canal.llamadas).toHaveLength(1);
    expect(arreglo.borrador).toMatchObject({
      tipo: 'ARREGLO',
      contrato_id: contratoId,
      unidad_id: unidadOcupadaId,
      urgencia: 'ALTO',
      emergencia: true,
    });
    expect(arreglo.respuesta).toMatch(/^Si hay peligro, llama primero al 123/);
    expect(await contarFilas()).toEqual(antes);
  });

  it('PS-B2: «huele a gas» muestra primero el aviso aunque el modelo solo converse', async () => {
    const responder = { tipo: 'RESPONDER', texto: 'Revisa la estufa.' };
    canal.configurar('asistente-paso', responder);
    const r = await enviar('Huele a gas en la sala', tokenInquilino);
    expect(r).toMatchObject({ emergencia: true, borrador: null });
    expect(r.respuesta).toMatch(
      /^Si hay peligro, llama primero al 123, o al 164 si es gas\.\nRevisa la estufa\.$/,
    );
    const arrendador = await enviar('Huele a gas en la sala');
    expect(arrendador).toMatchObject({
      emergencia: false,
      respuesta: 'Revisa la estufa.',
    });
  });

  it('un INQUILINO no puede preparar cobros', async () => {
    usa('preparar_cobros', {});
    const r = await enviar('cóbrale a todos mis vecinos', tokenInquilino);
    expect(r).toMatchObject({ borrador: null, herramientas_usadas: [] });
  });

  it('OpenAPI: borrador es una unión discriminada por tipo, o null', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const esquema = doc.components?.schemas?.RespuestaAsistenteDto as {
      required: string[];
      properties: Record<string, object>;
    };
    expect(esquema.required).toContain('borrador');
    expect(esquema.properties.borrador).toMatchObject({
      nullable: true,
      discriminator: { propertyName: 'tipo' },
    });
  });
});
