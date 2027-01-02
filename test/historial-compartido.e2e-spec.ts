import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { getMetadataStorage } from 'class-validator';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { ArrendadorGuard } from '../src/auth/auth.module';
import {
  type Compartido,
  ConHistoria,
  DE_ANTES,
  type Visto,
} from './historial-compartido.datos';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

describe('El historial que se comparte (BK4 J4, R24)', () => {
  let prueba: AppDePrueba;
  let h: ConHistoria;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    h = await ConHistoria.crear(prueba);
  });

  const codigoDe = (r: { body: unknown }) =>
    (r.body as { codigo: string }).codigo;
  const entero = ({
    status,
    text,
    headers,
  }: {
    status: number;
    text: string;
    headers: Record<string, string>;
  }) => `${status} ${headers['cache-control']} ${text}`;
  const pagosDe = async (id: string) =>
    (await h.mio()).arriendos.find((a) => a.contrato_id === id)!.pagos;

  // ---- Lo que dice ----

  it('cuenta los meses a tiempo, tarde y los que debe, igual que el panel de la persona', async () => {
    const id = await h.arriendo('aaaaaaattadd');
    expect((await h.mio()).arriendos).toEqual([
      {
        contrato_id: id,
        tipo: 'APARTAMENTO',
        ciudad: 'Bogotá',
        localidad: 'Suba',
        barrio: DE_ANTES.barrio,
        meses: 12,
        pagos: { a_tiempo: 8, tarde: 2, debe: 2, en_acuerdo: 0, de_prueba: 0 },
        aviso: null,
        opinion: null,
      },
    ]);
    const panel = await h.c.e
      .get(`/inquilino/contratos/${id}/panel`, h.c.persona.token)
      .expect(200);
    expect(panel.body).toMatchObject({
      puntualidad: { a_tiempo: 8, total: 12 },
    });
  });

  it('un mes dentro de un acuerdo al día no cuenta otra vez como tarde ni como deuda; con una cuota vencida, sí', async () => {
    const id = await h.arriendo('aaaaaaaattdd');
    const { cuotas } = await h.acuerdo(id, 2, 5);
    expect(await pagosDe(id)).toEqual({
      a_tiempo: 8,
      tarde: 2,
      debe: 0,
      en_acuerdo: 2,
      de_prueba: 0,
    });
    // Pagada la primera cuota, el mes que cubrió sigue sin contar como tarde.
    const abono = {
      periodo: new Date(enDias(0)),
      fecha_reportada: new Date(enDias(0)),
      concepto: 'CUOTA_ACUERDO' as const,
    };
    await h.pago(id, { ...abono, cuota_id: cuotas[0].id });
    expect(await pagosDe(id)).toMatchObject({
      tarde: 2,
      debe: 0,
      en_acuerdo: 2,
      de_prueba: 0,
    });
    await prueba.prisma.cuotaAcuerdo.update({
      where: { id: cuotas[1].id },
      data: { vence: new Date(enDias(-1)) },
    });
    expect(await pagosDe(id)).toEqual({
      a_tiempo: 8,
      tarde: 3,
      debe: 1,
      en_acuerdo: 0,
      de_prueba: 0,
    });
  });

  it('con menos de 3 meses no hay números: «Todavía no hay datos»', async () => {
    const corto = await h.arriendo('', {
      estado: 'ACTIVO',
      fecha_inicio: new Date(enDias(-80)),
      fecha_fin: new Date(enDias(285)),
    });
    // Lleva un año, pero en RentCheck solo se cuenta desde el mes pasado.
    const desdeHacePoco = await h.arriendo('dddddddddddd', {
      cuentas_desde: new Date(`${enDias(-32).slice(0, 7)}-01`),
    });
    const { arriendos } = await h.mio();
    for (const id of [corto, desdeHacePoco]) {
      expect(arriendos.find((a) => a.contrato_id === id)).toMatchObject({
        pagos: null,
        aviso: 'Todavía no hay datos',
      });
    }
  });

  it('solo salen los arriendos suyos que unió a su cuenta y que ya empezaron', async () => {
    const id = await h.arriendo();
    await h.arriendo('', { vinculado_en: null });
    await h.arriendo('', { estado: 'CANCELADO' });
    await h.arriendo('', {
      estado: 'PROGRAMADO',
      fecha_inicio: new Date(enDias(5)),
      fecha_fin: new Date(enDias(300)),
    });
    const otra = await ConHistoria.crear(prueba);
    await otra.arriendo();
    expect((await h.mio()).arriendos.map((a) => a.contrato_id)).toEqual([id]);
  });

  it('la opinión de quien arrendaba sale solo cuando ya se publicó y no se retiró', async () => {
    const id = await h.arriendo();
    const opinion = async () => (await h.mio()).arriendos[0].opinion;
    await h.opinion(id, null);
    expect(await opinion()).toBeNull();
    // Y por el error tampoco se sabe si existe.
    const conEsperando = await h.vistaPrevia({
      contratos: [id],
      con_opinion: [id],
    });
    await prueba.prisma.opinion.deleteMany();
    const sinNinguna = await h.vistaPrevia({
      contratos: [id],
      con_opinion: [id],
    });
    expect(codigoDe(sinNinguna)).toBe('SIN_OPINION');
    expect(entero(conEsperando)).toBe(entero(sinNinguna));

    await h.opinion(id);
    expect(await opinion()).toEqual({
      cuido_el_lugar: 'BIEN',
      aviso_los_danos: null,
      convivencia: 'REGULAR',
      devolucion: null,
      comunicacion: null,
    });
    await prueba.prisma.opinion.updateMany({
      data: { retirada_en: new Date() },
    });
    expect(await opinion()).toBeNull();
  });

  // ---- Compartir ----

  it('quien lo recibe ve exactamente la vista previa, y nada que diga dónde, con quién, cuándo ni cuánto', async () => {
    const con = await h.arriendo('aaaaaaaattdd');
    const sin = await h.arriendo('aaaaaaaaaaat');
    const callado = await h.arriendo('dddddddddddd');
    await h.opinion(con);
    await h.opinion(sin);
    await h.opinion(callado);
    const escogido = { contratos: [con, sin], con_opinion: [con], dias: 15 };
    const previa = await h.vistaPrevia(escogido).expect(200);
    await h.recibe().expect(404);

    const r = await h.compartir(escogido);
    expect(r.status).toBe(200);
    const recibida = await h.recibe().expect(200);
    expect(recibida.text).toBe(previa.text);
    expect((r.body as Compartido).compartido).toEqual({
      contratos: escogido.contratos,
      con_opinion: [con],
      se_ve: recibida.body as Visto,
    });
    expect(recibida.headers['cache-control']).toBe('no-store');

    const { hasta, arriendos } = recibida.body as Visto;
    expect(hasta).toBe(enDias(15));
    expect(arriendos.map((a) => a.opinion !== null).sort()).toEqual([
      false,
      true,
    ]);
    expect(Object.keys(arriendos[0]).sort()).toEqual([
      'aviso',
      'barrio',
      'ciudad',
      'localidad',
      'meses',
      'opinion',
      'pagos',
      'tipo',
    ]);
    for (const dato of [
      con,
      sin,
      callado,
      h.antes.arrendadorId,
      h.c.persona.id,
      DE_ANTES.direccion,
      DE_ANTES.unidad,
      'Petronila',
      'Cifuentes',
      '100000000',
    ]) {
      expect(recibida.text).not.toContain(dato);
    }
    expect(recibida.text.replace(hasta, '')).not.toMatch(/\d{4}-\d{2}/);
  });

  it('se calcula al leer: lo que cambia después, cambia también para quien lo ve', async () => {
    const id = await h.arriendo('aaaaaaaaaaad');
    await h.opinion(id);
    expect(
      (await h.compartir({ contratos: [id], con_opinion: [id] })).status,
    ).toBe(200);
    const ve = async () =>
      ((await h.recibe().expect(200)).body as Visto).arriendos[0];
    expect((await ve()).pagos).toMatchObject({ debe: 1 });
    await prueba.prisma.pago.deleteMany({ where: { contrato_id: id } });
    await prueba.prisma.opinion.updateMany({
      data: { retirada_en: new Date() },
    });
    expect(await ve()).toMatchObject({ pagos: { debe: 12 }, opinion: null });
  });

  it('hay que leer el texto de hoy y decir que sí, con 7, 15 o 30 días y solo lo suyo', async () => {
    const id = await h.arriendo();
    const deOtra = await ConHistoria.crear(prueba);
    const ajeno = await deOtra.arriendo();
    const malos: [object, number, string][] = [
      [{ contratos: [id], entiendo: false }, 400, 'VALIDACION'],
      [{ contratos: [id], entiendo: undefined }, 400, 'VALIDACION'],
      [{ contratos: [id], version_texto: undefined }, 400, 'VALIDACION'],
      [
        { contratos: [id], version_texto: '2020-01' },
        409,
        'AUTORIZACION_CAMBIO',
      ],
      [{ contratos: [id], dias: 8 }, 400, 'VALIDACION'],
      [{ contratos: [] }, 400, 'VALIDACION'],
      [{ contratos: [id, id] }, 400, 'VALIDACION'],
      [{ contratos: [id], con_opinion: [ajeno] }, 400, 'VALIDACION'],
      [{ contratos: [id], con_opinion: [id] }, 409, 'SIN_OPINION'],
      [{ contratos: [id, ajeno] }, 404, 'NO_ENCONTRADO'],
    ];
    for (const [cuerpo, estado, codigo] of malos) {
      const r = await h.compartir(cuerpo);
      expect([cuerpo, r.status, codigoDe(r)]).toEqual([cuerpo, estado, codigo]);
    }
    expect(await prueba.prisma.historialCompartido.count()).toBe(0);
    await h.recibe().expect(404);
  });

  it('compartir otra vez reemplaza lo anterior, repetir no hace nada y dos a la vez dejan un solo permiso', async () => {
    const [uno, dos] = [await h.arriendo(), await h.arriendo('tttttttttttt')];
    expect((await h.compartir({ contratos: [uno] })).status).toBe(200);
    expect((await h.compartir({ contratos: [uno] })).status).toBe(200);
    const vivos = () =>
      prueba.prisma.historialCompartido.count({ where: { quitado_en: null } });
    expect(await prueba.prisma.historialCompartido.count()).toBe(1);
    expect((await h.compartir({ contratos: [dos], dias: 30 })).status).toBe(
      200,
    );
    expect(await vivos()).toBe(1);
    expect((await h.recibe()).body).toMatchObject({
      hasta: enDias(30),
      arriendos: [{ pagos: { a_tiempo: 0, tarde: 12 } }],
    });
    for (let vuelta = 0; vuelta < 5; vuelta += 1) {
      const respuestas = await Promise.all(
        [[uno], [dos], [uno, dos], [uno]].map((contratos) =>
          h.compartir({ contratos }),
        ),
      );
      expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      expect(await vivos()).toBe(1);
    }
    const { compartido } = await h.compartido();
    expect((await h.recibe()).body).toEqual(compartido!.se_ve);
    // Un solo aviso sin leer, el último.
    expect(
      (await h.c.avisos('arrienda')).filter(
        ({ tipo }) => tipo === 'HISTORIAL_COMPARTIDO',
      ),
    ).toHaveLength(1);
  });

  it('cada vez que se comparte o se quita queda un hecho, sin nada de la persona, y quien arrienda no lo lee', async () => {
    const id = await h.arriendo();
    await h.compartir({ contratos: [id], dias: 7 });
    await h.quitar().expect(200);
    await h.quitar().expect(200);
    const hechos = await prueba.prisma.hecho.findMany({
      where: { tipo: { in: ['HISTORIAL_COMPARTIDO', 'HISTORIAL_QUITADO'] } },
      orderBy: { secuencia: 'asc' },
      select: {
        tipo: true,
        actor: true,
        actor_id: true,
        contrato_id: true,
        despues: true,
      },
    });
    const quien = {
      actor: 'INQUILINO',
      actor_id: h.c.persona.id,
      contrato_id: null,
    };
    expect(hechos).toEqual([
      {
        ...quien,
        tipo: 'HISTORIAL_COMPARTIDO',
        despues: { conversacion: h.c.id, hasta: enDias(7), arriendos: 1 },
      },
      {
        ...quien,
        tipo: 'HISTORIAL_QUITADO',
        despues: { conversacion: h.c.id },
      },
    ]);
    expect((await h.c.e.get('/cuenta/mis-datos').expect(200)).text).not.toMatch(
      /HISTORIAL_/,
    );
  });

  // ---- Dejar de ver ----

  const COMO_SE_ACABA: [string, (h: ConHistoria) => Promise<unknown>][] = [
    ['lo quitó', (x) => x.quitar().expect(200)],
    [
      'se venció',
      (x) =>
        prueba.prisma.historialCompartido.updateMany({
          where: { conversacion_id: x.c.id },
          data: {
            desde: new Date(Date.now() - 2_000),
            hasta: new Date(Date.now() - 1_000),
          },
        }),
    ],
    [
      'la cerró quien arrienda',
      (x) => x.c.post('arrienda', '/cerrar').expect(200),
    ],
    ['la cerró quien busca', (x) => x.c.post('busca', '/cerrar').expect(200)],
    [
      'se quitó el anuncio',
      (x) => x.c.e.post(`/anuncios/${x.c.anuncio.id}/quitar`).expect(200),
    ],
    [
      'la bloqueó quien busca',
      (x) => x.c.post('busca', '/bloqueo').expect(200),
    ],
    [
      'la bloqueó quien arrienda',
      (x) => x.c.post('arrienda', '/bloqueo').expect(200),
    ],
    [
      'cerró su cuenta',
      (x) =>
        x.c.e
          .post(
            '/cuenta/baja',
            { contrasena: 'clave1234', entiendo: true },
            x.c.persona.token,
          )
          .expect(200),
    ],
  ];

  it('vencido, quitado, cerrado, bloqueado, ajeno y nunca compartido responden igual, byte por byte', async () => {
    const nunca = entero(await h.recibe().expect(404));
    expect(nunca).toBe(
      `404 no-store ${JSON.stringify({
        statusCode: 404,
        codigo: 'NO_ENCONTRADO',
        mensaje: 'No hay nada para mostrar.',
        message: 'No hay nada para mostrar.',
      })}`,
    );
    for (const [como, acabar] of COMO_SE_ACABA) {
      const x = await ConHistoria.crear(prueba);
      const id = await x.arriendo();
      expect([como, (await x.compartir({ contratos: [id] })).status]).toEqual([
        como,
        200,
      ]);
      await x.recibe().expect(200);
      // Ajena: con el permiso vivo, otra cuenta recibe lo mismo que si no existiera.
      expect(entero(await x.recibe(h.c.e.token))).toBe(nunca);
      await acabar(x);
      expect([como, entero(await x.recibe())]).toEqual([como, nunca]);
    }
    const inventada = await h.c.e.get(
      `/conversaciones/${h.c.persona.id}/historial`,
    );
    expect(entero(inventada)).toBe(nunca);
  }, 60_000);

  it('al quitarlo no queda un aviso que diga que lo compartió; al vencerse, la tarea del día lo borra', async () => {
    const id = await h.arriendo();
    const feed = async () =>
      (await h.c.e.get('/alertas/feed').expect(200)).text;
    const sinCompartir = await feed();
    await h.compartir({ contratos: [id] });
    expect(await feed()).toContain('HISTORIAL_COMPARTIDO');
    await h.quitar().expect(200);
    expect(await feed()).toBe(sinCompartir);

    await h.compartir({ contratos: [id] });
    const tareas = () =>
      prueba.app.get(AlertaSchedulerService).ejecutarTareasDiarias();
    await tareas();
    expect(await feed()).toContain('HISTORIAL_COMPARTIDO');
    await prueba.prisma.historialCompartido.updateMany({
      where: { quitado_en: null },
      data: { desde: new Date(0), hasta: new Date(1) },
    });
    expect(await tareas()).toContainEqual(
      expect.objectContaining({
        tarea: 'historiales_vencidos',
        estado: 'ok',
        detalle: { avisos_borrados: 1 },
      }),
    );
    expect(await feed()).not.toContain('HISTORIAL_COMPARTIDO');
  });

  it('quien lo comparte ve qué deja ver; con la conversación cerrada o con un bloqueo no se comparte, pero sí se quita', async () => {
    const id = await h.arriendo();
    expect(await h.compartido()).toEqual({ compartido: null });
    await h.compartir({ contratos: [id] });
    expect((await h.compartido()).compartido).toMatchObject({
      contratos: [id],
      con_opinion: [],
      se_ve: { hasta: enDias(7) },
    });
    // Que le bloquearon no se le dice: sigue viendo lo que escogió.
    await h.c.post('arrienda', '/bloqueo').expect(200);
    expect((await h.compartido()).compartido).not.toBeNull();
    expect(codigoDe(await h.compartir({ contratos: [id], dias: 30 }))).toBe(
      'NO_PUEDES_ESCRIBIR',
    );
    await h.quitar().expect(200);
    expect(await h.compartido()).toEqual({ compartido: null });

    const x = await ConHistoria.crear(prueba);
    const suyo = await x.arriendo();
    await x.c.post('busca', '/cerrar').expect(200);
    const r = await x.compartir({ contratos: [suyo] });
    expect([r.status, codigoDe(r)]).toEqual([409, 'NO_PUEDES_ESCRIBIR']);
    await x.quitar().expect(200);
    // La de otra persona es como si no existiera.
    const ajena = h.c.ruta('busca', '/historial');
    await h.c.e.get(ajena, x.c.persona.token).expect(404);
    await h.c.e.eliminar(ajena, x.c.persona.token).expect(404);
  });

  it('con el portal apagado no se comparte ni se ve', async () => {
    const id = await h.arriendo();
    await h.compartir({ contratos: [id] });
    process.env.PORTAL_ACTIVO = 'no';
    try {
      await h.recibe().expect(404);
      await h.quitar().expect(404);
    } finally {
      delete process.env.PORTAL_ACTIVO;
    }
    await h.recibe().expect(200);
  });

  it('compartirlo no cambia la cuenta de nadie', async () => {
    const id = await h.arriendo('aaaaaaaattdd');
    const cuentas = async () => [
      (await h.antes.get(`/contratos/${id}/estado-cuenta`).expect(200)).text,
      (await h.antes.get('/arrendadores/panel').expect(200)).text,
    ];
    const antes = await cuentas();
    await h.compartir({ contratos: [id] });
    expect(await cuentas()).toEqual(antes);
  });

  // ---- Ninguna otra puerta ----

  interface Ruta {
    metodo: string;
    ruta: string;
    /** Los campos que valida de lo que recibe. */
    campos: string[];
  }
  const camposDe = (clase: object, nombre: string): string[] =>
    (
      (Reflect.getMetadata('design:paramtypes', clase, nombre) ?? []) as (
        (new () => object) | undefined
      )[]
    ).flatMap((tipo) =>
      tipo
        ? getMetadataStorage()
            .getTargetValidationMetadatas(tipo, '', false, false)
            .map(({ propertyName }) => propertyName)
        : [],
    );
  /** Las que tienen el guard de quien arrienda, también las que no salen en Swagger. */
  function rutasDeArrendador(): Ruta[] {
    const guards = (donde: object) =>
      (Reflect.getMetadata('__guards__', donde) ?? []) as unknown[];
    const caminos = (donde: object) =>
      [Reflect.getMetadata('path', donde) as string | string[]].flat();
    const rutas: Ruta[] = [];
    for (const modulo of prueba.app.get(ModulesContainer).values()) {
      for (const { metatype } of modulo.controllers.values()) {
        const clase = metatype as unknown as { prototype: object };
        const propio = clase.prototype as Record<string, unknown>;
        for (const nombre of Object.getOwnPropertyNames(propio)) {
          const metodo = propio[nombre];
          if (nombre === 'constructor' || typeof metodo !== 'function')
            continue;
          const verbo = Reflect.getMetadata('method', metodo) as
            RequestMethod | undefined;
          if (verbo === undefined) continue;
          if (
            ![...guards(clase), ...guards(metodo)].includes(ArrendadorGuard)
          ) {
            continue;
          }
          for (const base of caminos(clase)) {
            for (const resto of caminos(metodo)) {
              rutas.push({
                metodo: RequestMethod[verbo],
                campos: camposDe(clase.prototype, nombre),
                ruta: `/${[base, resto]
                  .map((parte) => parte.replace(/^\/|\/$/g, ''))
                  .filter(Boolean)
                  .join('/')}`,
              });
            }
          }
        }
      }
    }
    return rutas;
  }

  it('ninguna ruta de quien arrienda recibe a una persona ni muestra el historial de quien no se lo compartió', async () => {
    const rutas = rutasDeArrendador();
    expect(rutas.length).toBeGreaterThan(150);
    expect(
      rutas
        .filter(({ ruta }) => ruta.includes('historial'))
        .map(({ metodo, ruta }) => `${metodo} ${ruta}`),
    ).toEqual(['GET /conversaciones/:id/historial']);
    const parametros = new Set(
      rutas.flatMap(({ ruta }) => ruta.match(/:\w+/g) ?? []),
    );
    expect([...parametros].filter((p) => /inquilino|persona/i.test(p))).toEqual(
      [],
    );

    // La persona sí se lo compartió a alguien más, y quien pregunta también tiene una conversación con ella.
    const id = await h.arriendo('aaaaaaaattdd');
    await h.opinion(id);
    const otro = await h.conOtro();
    expect(
      (await otro.compartir({ contratos: [id], con_opinion: [id] })).status,
    ).toBe(200);
    expect((await otro.recibe().expect(200)).text).toContain(DE_ANTES.barrio);

    const { unidad_id } = await prueba.prisma.contrato.findUniqueOrThrow({
      where: { id },
    });
    const { id: permiso } =
      await prueba.prisma.historialCompartido.findFirstOrThrow();
    const ids = [
      h.c.id,
      otro.c.id,
      h.c.persona.id,
      id,
      unidad_id,
      permiso,
      h.antes.arrendadorId,
    ];
    const seEscapa: string[] = [];
    let respondieron = 0;
    for (const { metodo, ruta } of rutas) {
      if (metodo !== 'GET') continue;
      for (const uno of ruta.includes(':') ? ids : [ids[0]]) {
        const concreta = ruta
          .replace(/:mes\b/g, enDias(-40).slice(0, 7))
          .replace(/:\w+/g, uno);
        for (const query of [
          '',
          `?inquilino_id=${h.c.persona.id}&contrato_id=${id}`,
        ]) {
          const r = await h.c.e.get(`${concreta}${query}`);
          if (r.status === 200) respondieron += 1;
          const cuerpo =
            r.text ??
            (Buffer.isBuffer(r.body) ? r.body.toString('latin1') : '');
          if (cuerpo.includes(DE_ANTES.barrio) || cuerpo.includes('a_tiempo')) {
            seEscapa.push(`${concreta}${query}`);
          }
        }
      }
    }
    expect(respondieron).toBeGreaterThan(20);
    expect(seEscapa).toEqual([]);
  }, 120_000);

  it('ningún cuerpo ni filtro nombra a una persona, salvo para crearle un contrato', () => {
    const documento = SwaggerModule.createDocument(
      prueba.app,
      new DocumentBuilder().build(),
    );
    const esquemas = documento.components!.schemas as Record<
      string,
      { properties?: Record<string, unknown> }
    >;
    const nombra = (campos: string[]) =>
      campos.some((campo) => /inquilino|persona_id|cedula/i.test(campo));
    const deArrendador = new Map(
      rutasDeArrendador().map(({ metodo, ruta, campos }) => [
        `${metodo} ${ruta.replace(/:(\w+)/g, (_, p: string) => `{${p}}`)}`,
        campos,
      ]),
    );
    // Por lo que valida el servidor y por lo que dice el contrato de la API: cada uno ve rutas que el otro no.
    const queNombran = new Set(
      [...deArrendador].flatMap(([cual, campos]) =>
        nombra(campos) ? [cual] : [],
      ),
    );
    for (const [ruta, operaciones] of Object.entries(documento.paths)) {
      for (const [metodo, operacion] of Object.entries(
        operaciones as Record<string, Record<string, unknown>>,
      )) {
        const cual = `${metodo.toUpperCase()} ${ruta}`;
        if (!deArrendador.has(cual)) continue;
        const parametros = (operacion.parameters ?? []) as { name: string }[];
        const cuerpo = JSON.stringify(operacion.requestBody ?? {});
        const campos = [...cuerpo.matchAll(/schemas\/(\w+)/g)].flatMap(
          ([, nombre]) => Object.keys(esquemas[nombre]?.properties ?? {}),
        );
        if (nombra([...parametros.map((p) => p.name), ...campos])) {
          queNombran.add(cual);
        }
      }
    }
    expect([...queNombran].sort()).toEqual([
      // La cédula propia.
      'PATCH /arrendadores/perfil',
      'PATCH /contratos/{id}/inquilino',
      'POST /contratos',
      'POST /contratos/existente',
      'POST /invitaciones-arriendo/{id}/tomar',
    ]);
  });

  it('quien arrienda no entra por el lado de la persona', async () => {
    const extrano = await Escenario.crear(prueba.app, 'Otra Cuenta');
    await extrano.get('/inquilino/historial').expect(401);
    await extrano
      .post('/inquilino/historial/vista-previa', { contratos: [], dias: 7 })
      .expect(401);
  });
});
