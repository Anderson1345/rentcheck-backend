// PS-B2: precio sugerido por unidad, de punta a punta con IA_PROVEEDOR=falso (sin red).
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  EstadoContrato,
  Prisma,
  TipoPlantillaContrato,
  TipoUnidad,
  UsoPermitido,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { MAX_CENTAVOS_INT } from '../src/common/dinero.constants';
import { configurarApp } from '../src/configurar-app';
import { CanalIaFalso } from '../src/ia/canal-falso';
import { ErrorProveedorIa } from '../src/ia/canal-ia.interface';
import { CANAL_IA } from '../src/ia/ia.constants';
import { IaService } from '../src/ia/ia.service';
import type { PrecioSugeridoRespuestaDto } from '../src/precio-sugerido/dto/precio-sugerido-respuesta.dto';
import {
  caracteristicasVacias,
  TAREA_EXTRAER_CARACTERISTICAS as TAREA,
} from '../src/precio-sugerido/precio-sugerido.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias, hoyDePrueba } from './helpers/fechas.helper';
import { limpiarBd, limpiarHechos } from './helpers/limpiar-bd';

const MILLON = 100_000_000; // $1.000.000 en centavos
const VARIABLES = [
  'IA_PROVEEDOR',
  'IA_CUOTA_USUARIO_DIA',
  'IA_CUOTA_GLOBAL_DIA',
  'NODE_ENV',
] as const;
const dia = (dias: number) => new Date(`${enDias(dias)}T00:00:00.000Z`);

interface Dueno {
  id: string;
  token: string;
  inquilinoId: string;
}

describe('POST /unidades/:id/precio-sugerido (e2e, PS-B2)', () => {
  const originales: Record<string, string | undefined> = {};
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let canal: CanalIaFalso;
  let a: Dueno;
  let b: Dueno;
  let tokenInquilino: string;
  let peticiones = 0;

  const pedir = (
    token: string | undefined,
    unidadId: string,
    cuerpo?: unknown,
    ip = `10.30.${Math.floor(++peticiones / 250)}.${(peticiones % 250) + 1}`,
  ) => {
    const r = request(app.getHttpServer())
      .post(`/unidades/${unidadId}/precio-sugerido`)
      .set('X-Forwarded-For', ip);
    if (token) r.set('Authorization', `Bearer ${token}`);
    return r.send(cuerpo as object | undefined);
  };
  const estimar = async (unidadId: string, cuerpo: object = {}) =>
    (await pedir(a.token, unidadId, cuerpo).expect(HttpStatus.OK))
      .body as PrecioSugeridoRespuestaDto;

  async function dueno(letra: string): Promise<Dueno> {
    const r = await registrarArrendador(
      app,
      `Arrendador ${letra}`,
      `precio-${letra}-${randomUUID().slice(0, 8)}@correo.com`,
    );
    const { id } = await crearInquilino(app, r.access_token);
    return { id: r.arrendador.id, token: r.access_token, inquilinoId: id };
  }

  /** Una unidad en su propio inmueble (así puede tener tope). */
  async function unidad(
    de: Dueno,
    datos: Partial<Prisma.UnidadUncheckedCreateInput> = {},
    inmueble: Partial<Prisma.InmuebleUncheckedCreateInput> = {},
  ): Promise<string> {
    const fila = await prisma.unidad.create({
      data: {
        nombre: 'Unidad secreta',
        tipo: TipoUnidad.APARTAMENTO,
        uso_permitido: UsoPermitido.RESIDENCIAL,
        canon_base_centavos: 0,
        acepta_mascotas: false,
        metros_cuadrados: 50,
        ...datos,
        inmueble_id: (
          await prisma.inmueble.create({
            data: {
              arrendador_id: de.id,
              direccion: 'Calle reservada 45',
              ciudad: 'Bogotá',
              matricula_inmobiliaria: randomUUID(),
              ...inmueble,
            },
          })
        ).id,
      },
    });
    return fila.id;
  }

  const contrato = (
    de: Dueno,
    unidadId: string,
    datos: Partial<Prisma.ContratoUncheckedCreateInput> = {},
  ) =>
    prisma.contrato.create({
      data: {
        arrendador_id: de.id,
        unidad_id: unidadId,
        inquilino_id: de.inquilinoId,
        inquilino_nombre: 'Persona Reservada',
        inquilino_cedula: '1020304050',
        inquilino_telefono: '3005556677',
        tipo_plantilla: TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820,
        canon_centavos: MILLON,
        dia_pago: 5,
        forma_pago: 'Transferencia',
        datos_recaudo: 'Cuenta 1',
        fecha_inicio: dia(-30),
        fecha_fin: dia(335),
        estado: EstadoContrato.ACTIVO,
        ...datos,
      },
    });

  const conAvaluo = (avaluo: bigint) => ({
    avaluo_catastral_centavos: avaluo,
    avaluo_anio: hoyDePrueba().getUTCFullYear(),
  });

  /** Huella del contenido de todas las tablas, salvo el contador de uso de la IA. */
  async function huellaDeLaBase(): Promise<Record<string, string>> {
    const tablas = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename::text FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1`;
    const huella: Record<string, string> = {};
    for (const { tablename } of tablas) {
      if (tablename === 'UsoIa') continue;
      const [fila] = await prisma.$queryRawUnsafe<{ h: string }[]>(
        `SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS h FROM "${tablename}" t`,
      );
      huella[tablename] = fila.h;
    }
    return huella;
  }

  beforeAll(async () => {
    for (const v of VARIABLES) originales[v] = process.env[v];
    process.env.IA_PROVEEDOR = 'falso';
    process.env.NODE_ENV = 'test';
    process.env.IA_CUOTA_USUARIO_DIA = '100000';
    process.env.IA_CUOTA_GLOBAL_DIA = '100000';
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService, { strict: false });
    canal = app.get<CanalIaFalso>(CANAL_IA, { strict: false });
    await limpiarBd(prisma);
    a = await dueno('a');
    b = await dueno('b');
    const inmueble = await crearInmueble(app, a.token, randomUUID());
    const creado = await crearContrato(
      app,
      a.token,
      inmueble.unidades[0].id,
      a.inquilinoId,
    );
    tokenInquilino = await autenticarInquilino(
      app,
      creado.codigo_acceso!.codigo,
      `precio-i-${randomUUID().slice(0, 8)}@correo.com`,
    );
  });

  beforeEach(async () => {
    canal.reiniciar();
    await prisma.$transaction(limpiarHechos);
    await prisma.codigoAcceso.deleteMany();
    await prisma.alerta.deleteMany();
    await prisma.documentoContrato.deleteMany();
    await prisma.contrato.deleteMany();
    await prisma.unidad.deleteMany();
    await prisma.inmueble.deleteMany();
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await limpiarBd(prisma);
    await app.close();
    for (const v of VARIABLES) {
      if (originales[v] === undefined) delete process.env[v];
      else process.env[v] = originales[v];
    }
  });

  it('sin comparables: 200 sin cifra, con el tope y qué falta; no gasta IA', async () => {
    const id = await unidad(a, {}, conAvaluo(4_000_000_000n));
    const r = await estimar(id, { descripcion: 'Remodelado y con ascensor' });
    expect(r).toEqual({
      version_reglas: expect.any(String) as string,
      confianza: 'SIN_DATOS',
      rango: null,
      sugerido_centavos: null,
      anclas: [],
      ajustes: [],
      advertencias: ['ES_ESTIMACION_NO_AVALUO'],
      tope_legal: {
        aplica: true,
        tope_centavos: 80_000_000,
        base: 'DOS_VECES_AVALUO',
        motivo_sin_tope: null,
        avaluo_anio: hoyDePrueba().getUTCFullYear(),
        advertencias: [],
      },
      explicacion: expect.stringContaining('Agrega comparables') as string,
      caracteristicas: caracteristicasVacias(),
      ia: { usada: false },
      base: { area_m2: 50, comparables_propios: 0, comparables_declarados: 0 },
    });
    expect(canal.llamadas).toHaveLength(0);
    // Sin cuerpo es lo mismo que un objeto vacío.
    const sinCuerpo = await pedir(a.token, id).expect(HttpStatus.OK);
    expect(sinCuerpo.body).toMatchObject({ confianza: 'SIN_DATOS' });
  });

  it('solo propios: por m², sin datos de los otros contratos en la respuesta', async () => {
    const id = await unidad(a);
    const otra = await unidad(
      a,
      { metros_cuadrados: 100 },
      { ciudad: 'BOGOTA' },
    );
    const suyo = await contrato(a, otra, { canon_centavos: 2 * MILLON });
    const r = await estimar(id);
    expect(r).toMatchObject({
      sugerido_centavos: MILLON,
      confianza: 'MEDIA',
      anclas: [{ origen: 'PROPIO', cantidad: 1, peso: 1 }],
      base: { comparables_propios: 1, comparables_declarados: 0 },
    });
    const texto = JSON.stringify(r);
    for (const privado of [
      suyo.id,
      otra,
      a.inquilinoId,
      'Persona Reservada',
      '1020304050',
      '3005556677',
      'Calle reservada',
      'Unidad secreta',
    ])
      expect(texto).not.toContain(privado);
  });

  it('solo declarados: siempre DECLARADO, con su advertencia y confianza baja', async () => {
    const id = await unidad(a);
    const r = await estimar(id, {
      comparables: [{ canon_centavos: 2 * MILLON, area_m2: 100 }],
    });
    expect(r).toMatchObject({
      sugerido_centavos: MILLON,
      confianza: 'BAJA',
      anclas: [{ origen: 'DECLARADO', cantidad: 1, peso: 1 }],
      base: { comparables_propios: 0, comparables_declarados: 1 },
    });
    expect(r.advertencias).toContain('COMPARABLES_DECLARADOS');
  });

  it('propios y declarados con descripción: mitad y mitad, con ajustes; la IA no recibe datos de la unidad', async () => {
    const id = await unidad(a);
    await contrato(a, await unidad(a));
    canal.configurar(TAREA, {
      ...caracteristicasVacias(),
      estado: 'REMODELADO',
      parqueadero: 'CUBIERTO',
    });
    const r = await estimar(id, {
      descripcion: '  Remodelado, con parqueadero cubierto ',
      comparables: [{ canon_centavos: 2 * MILLON }],
    });
    // (1.000.000 + 2.000.000) / 2 = 1.500.000; +10 % = 1.650.000.
    expect(r.sugerido_centavos).toBe(165_000_000);
    expect(r.ajustes.map((x) => x.caracteristica)).toEqual([
      'PARQUEADERO_CUBIERTO',
      'REMODELADO',
    ]);
    expect(r.caracteristicas.estado).toBe('REMODELADO');
    expect(r.ia).toEqual({ usada: true });
    expect(r.base).toEqual({
      area_m2: 50,
      comparables_propios: 1,
      comparables_declarados: 1,
    });
    expect(canal.llamadas.map((l) => l.texto)).toEqual([
      'Remodelado, con parqueadero cubierto',
    ]);
  });

  it('con tope: ni el sugerido ni el máximo lo superan', async () => {
    const id = await unidad(a, {}, conAvaluo(4_000_000_000n));
    await contrato(a, await unidad(a), { canon_centavos: 3 * MILLON });
    const r = await estimar(id);
    expect(r.tope_legal.tope_centavos).toBe(80_000_000);
    expect(r.sugerido_centavos).toBe(80_000_000);
    expect(r.rango?.maximo_centavos).toBe(80_000_000);
    expect(r.advertencias).toContain('AJUSTADO_AL_TOPE_LEGAL');
  });

  it('local comercial: sin tope, y solo se compara con locales', async () => {
    const local = {
      tipo: TipoUnidad.LOCAL,
      uso_permitido: UsoPermitido.COMERCIAL,
    };
    const id = await unidad(a, local, conAvaluo(4_000_000_000n));
    await contrato(a, await unidad(a), { canon_centavos: 9 * MILLON });
    await contrato(a, await unidad(a, local), { canon_centavos: 3 * MILLON });
    const r = await estimar(id);
    expect(r.tope_legal).toMatchObject({
      aplica: false,
      tope_centavos: null,
      motivo_sin_tope: 'NO_APLICA',
    });
    expect(r.sugerido_centavos).toBe(3 * MILLON);
    expect(r.base.comparables_propios).toBe(1);
  });

  it('no cuentan: otro tipo, otro uso, otra ciudad, otro arrendador, cancelado, programado ni un contrato viejo', async () => {
    const id = await unidad(a);
    await contrato(a, await unidad(a, { tipo: TipoUnidad.CASA }));
    await contrato(
      a,
      await unidad(a, { uso_permitido: UsoPermitido.COMERCIAL }),
    );
    await contrato(a, await unidad(a, {}, { ciudad: 'Medellín' }));
    await contrato(b, await unidad(b));
    await contrato(a, await unidad(a), { estado: EstadoContrato.CANCELADO });
    await contrato(a, await unidad(a), { estado: EstadoContrato.PROGRAMADO });
    await contrato(a, await unidad(a), {
      estado: EstadoContrato.VENCIDO,
      fecha_inicio: dia(-800),
      fecha_fin: dia(-370),
    });
    // Su fecha de fin es reciente, pero terminó de verdad hace más de 12 meses.
    await contrato(a, await unidad(a), {
      estado: EstadoContrato.TERMINADO_ANTICIPADAMENTE,
      fecha_inicio: dia(-800),
      fecha_fin: dia(-40),
      terminacion_fecha_efectiva: dia(-400),
    });
    expect(await estimar(id)).toMatchObject({
      confianza: 'SIN_DATOS',
      sugerido_centavos: null,
      base: { comparables_propios: 0 },
    });

    await contrato(a, await unidad(a), {
      estado: EstadoContrato.VENCIDO,
      fecha_inicio: dia(-700),
      fecha_fin: dia(-340),
    });
    expect((await estimar(id)).base.comparables_propios).toBe(1);
  });

  it('unidad ocupada: su propio contrato no cuenta; desocupada, sí (uno por unidad)', async () => {
    const id = await unidad(a);
    await contrato(a, id, {
      estado: EstadoContrato.VENCIDO,
      canon_centavos: MILLON,
      fecha_inicio: dia(-400),
      fecha_fin: dia(-31),
    });
    const activo = await contrato(a, id, { canon_centavos: 5 * MILLON });
    expect(await estimar(id)).toMatchObject({
      confianza: 'SIN_DATOS',
      base: { comparables_propios: 0 },
    });

    await prisma.contrato.update({
      where: { id: activo.id },
      data: {
        estado: EstadoContrato.TERMINADO_ANTICIPADAMENTE,
        terminacion_fecha_efectiva: dia(-1),
      },
    });
    expect(await estimar(id)).toMatchObject({
      sugerido_centavos: 5 * MILLON,
      base: { comparables_propios: 1 },
    });
  });

  it('ajena, inexistente o con id inválido: el mismo 404, sin gastar IA', async () => {
    const ajena = await unidad(b);
    const cuerpo = {
      descripcion: 'Remodelado',
      comparables: [{ canon_centavos: MILLON }],
    };
    const respuestas: unknown[] = [];
    for (const id of [ajena, randomUUID()]) {
      const r = await pedir(a.token, id, cuerpo).expect(HttpStatus.NOT_FOUND);
      respuestas.push(r.body);
    }
    expect(respuestas[0]).toEqual(respuestas[1]);
    await pedir(a.token, 'no-es-uuid', cuerpo).expect(HttpStatus.NOT_FOUND);
    expect(canal.llamadas).toHaveLength(0);
  });

  it('sin token o con token de inquilino: 401', async () => {
    const id = await unidad(a);
    await pedir(undefined, id, {}).expect(HttpStatus.UNAUTHORIZED);
    await pedir(tokenInquilino, id, {}).expect(HttpStatus.UNAUTHORIZED);
  });

  it.each<[string, unknown]>([
    ['descripción de más de 600', { descripcion: 'a'.repeat(601) }],
    ['descripción que no es texto', { descripcion: 5 }],
    [
      'más de 5 comparables',
      { comparables: Array(6).fill({ canon_centavos: MILLON }) },
    ],
    ['comparables que no es lista', { comparables: {} }],
    ['comparable null', { comparables: [null] }],
    ['comparable sin canon', { comparables: [{ area_m2: 50 }] }],
    ['canon 0', { comparables: [{ canon_centavos: 0 }] }],
    ['canon con decimales', { comparables: [{ canon_centavos: 1.5 }] }],
    [
      'canon sobre el máximo de contratos',
      { comparables: [{ canon_centavos: MAX_CENTAVOS_INT + 1 }] },
    ],
    ['área 0', { comparables: [{ canon_centavos: MILLON, area_m2: 0 }] }],
    ['campo extra', { precio: 1 }],
    [
      'origen en un comparable',
      { comparables: [{ canon_centavos: MILLON, origen: 'PROPIO' }] },
    ],
    ['una lista como cuerpo', []],
  ])('400 VALIDACION: %s', async (_nombre, cuerpo) => {
    const r = await pedir(a.token, await unidad(a), cuerpo).expect(
      HttpStatus.BAD_REQUEST,
    );
    expect(r.body).toMatchObject({ codigo: 'VALIDACION' });
  });

  it('un área absurda da 400 COMPARABLES_FUERA_DE_RANGO, no un 500, y no gasta IA', async () => {
    const r = await pedir(a.token, await unidad(a), {
      descripcion: 'Remodelado',
      comparables: [{ canon_centavos: MILLON, area_m2: 1e-300 }],
    }).expect(HttpStatus.BAD_REQUEST);
    expect(r.body).toMatchObject({ codigo: 'COMPARABLES_FUERA_DE_RANGO' });
    expect(canal.llamadas).toHaveLength(0);
  });

  it('IA caída, con respuesta inválida, sin cupo o apagada: 200 con la misma cifra y ia.usada=false', async () => {
    const id = await unidad(a);
    const comparables = [{ canon_centavos: MILLON }];
    const esperado = {
      sugerido_centavos: MILLON,
      ajustes: [],
      caracteristicas: caracteristicasVacias(),
      ia: { usada: false },
    };
    canal.fallar(TAREA, new ErrorProveedorIa('SERVIDOR', 'caída'));
    expect(
      await estimar(id, { comparables, descripcion: 'Remodelado uno' }),
    ).toMatchObject(esperado);
    canal.configurar(TAREA, { ...caracteristicasVacias(), precio: 1 });
    expect(
      await estimar(id, { comparables, descripcion: 'Remodelado dos' }),
    ).toMatchObject(esperado);

    canal.reiniciar();
    const ia = app.get(IaService, { strict: false });
    const config = (ia as unknown as { config: { cuotaUsuarioDia: number } })
      .config;
    const cupo = config.cuotaUsuarioDia;
    config.cuotaUsuarioDia = 0;
    try {
      expect(
        await estimar(id, { comparables, descripcion: 'Remodelado tres' }),
      ).toMatchObject(esperado);
    } finally {
      config.cuotaUsuarioDia = cupo;
    }
    jest.spyOn(ia, 'disponible').mockReturnValue(false);
    expect(
      await estimar(id, { comparables, descripcion: 'Remodelado cuatro' }),
    ).toMatchObject(esperado);
    expect(canal.llamadas).toHaveLength(0);
  });

  it('la base queda igual', async () => {
    const id = await unidad(a, {}, conAvaluo(4_000_000_000n));
    await contrato(a, await unidad(a));
    canal.configurar(TAREA, caracteristicasVacias());
    const antes = await huellaDeLaBase();
    expect(Object.keys(antes)).toEqual(
      expect.arrayContaining(['Contrato', 'Unidad', 'Inmueble']),
    );
    await estimar(id, {
      descripcion: 'Con balcón',
      comparables: [{ canon_centavos: MILLON }],
    });
    expect(await huellaDeLaBase()).toEqual(antes);
  });

  it('más de 20 por minuto: 429', async () => {
    const id = await unidad(a);
    for (let i = 0; i < 20; i++)
      await pedir(a.token, id, {}, '10.31.0.1').expect(HttpStatus.OK);
    await pedir(a.token, id, {}, '10.31.0.1').expect(
      HttpStatus.TOO_MANY_REQUESTS,
    );
  });
});
