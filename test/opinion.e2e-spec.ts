import { RespuestaOpinion } from '@prisma/client';
import request from 'supertest';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import type { OpinionesDelLugarDto } from '../src/opinion/dto';
import { quienBusca } from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import {
  DEL_ARRIENDO,
  DEL_LUGAR,
  QUIEN_VIVIO,
  Terminado,
} from './opinion.datos';

describe('Opiniones de un arriendo que terminó (BK4 J4)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  const codigoDe = (r: { body: unknown }) =>
    (r.body as { codigo: string }).codigo;
  const tareas = async () => {
    const resultado = await prueba.app
      .get(AlertaSchedulerService)
      .ejecutarTareasDiarias();
    if (!Array.isArray(resultado)) throw new Error('Ya había una corrida.');
    return resultado.find(({ tarea }) => tarea === 'opiniones_por_salir');
  };
  const codigoDelAnuncio = async ({ unidadId }: Terminado) =>
    (
      await prueba.prisma.anuncio.findFirstOrThrow({
        where: { unidad_id: unidadId },
      })
    ).codigo;
  const publicas = (codigo: string) =>
    request(prueba.app.getHttpServer()).get(
      `/portal/anuncios/${codigo}/opiniones`,
    );
  const enPublico = async (codigo: string) =>
    ((await publicas(codigo).expect(200)).body as OpinionesDelLugarDto)
      .opiniones;
  const LISTAS = {
    tipo: 'OPINIONES_LISTAS',
    mensaje: expect.stringMatching(
      /^Ya salieron las opiniones del arriendo/,
    ) as string,
  };

  // ---- Cuándo salen ----

  it('salen juntas al llegar la segunda, con un aviso para cada quien, y desde ahí no cambian', async () => {
    const t = await Terminado.crear(prueba, e);
    await t.opinar('vive').expect(200);
    await t.opinar('vive', { ...DEL_LUGAR, ruido: 'MAL' }).expect(200);
    // Lo mismo otra vez no cuenta como cambio.
    const r = await t.opinar('vive', { ...DEL_LUGAR, ruido: 'MAL' });
    expect(r.body).toMatchObject({
      puedes_opinar: false,
      por_que_no: 'YA_OPINASTE',
      tuya: {
        estado: 'ESPERANDO',
        sale_el: enDias(14),
        la_puedes_cambiar: true,
        la_puedes_retirar: true,
        respuestas: { ...DEL_LUGAR, ruido: 'MAL' },
      },
    });
    expect(await t.avisos('vive')).toEqual([]);

    const segunda = await t.opinar('arrienda').expect(200);
    expect(segunda.body).toMatchObject({
      tuya: {
        estado: 'PUBLICADA',
        sale_el: null,
        la_puedes_cambiar: false,
        la_puedes_retirar: true,
      },
      la_de_la_otra_parte: {
        respuestas: { ...DEL_LUGAR, ruido: 'MAL' },
        respuesta: null,
        puedes_responder: true,
      },
    });
    expect((await t.ver('vive')).la_de_la_otra_parte).toEqual({
      respuestas: DEL_ARRIENDO,
    });
    for (const lado of ['vive', 'arrienda'] as const) {
      expect(await t.avisos(lado)).toEqual([{ ...LISTAS, contrato_id: t.id }]);
      const cambio = await t
        .opinar(lado, lado === 'vive' ? { agua: 'MAL' } : { devolucion: 'MAL' })
        .expect(409);
      expect(codigoDe(cambio)).toBe('OPINION_YA_SALIO');
    }
    // Un reintento de la que ya se envió no es un error.
    await t.opinar('arrienda').expect(200);
    await tareas();
    expect(await t.avisos('vive')).toHaveLength(1);
    expect(await t.avisos('arrienda')).toHaveLength(1);

    const hechos = await prueba.prisma.hecho.findMany({
      where: { contrato_id: t.id },
      orderBy: { secuencia: 'asc' },
      select: { tipo: true, actor: true, antes: true, despues: true },
    });
    expect(hechos).toEqual([
      ...(['OPINION_ENVIADA', 'OPINION_CAMBIADA'] as const).map((tipo) => ({
        tipo,
        actor: 'INQUILINO',
        antes: null,
        despues: null,
      })),
      {
        tipo: 'OPINION_ENVIADA',
        actor: 'ARRENDADOR',
        antes: null,
        despues: null,
      },
    ]);
  });

  it('las dos a la vez: quedan las dos publicadas y un solo aviso para cada quien', async () => {
    for (let vuelta = 0; vuelta < 5; vuelta += 1) {
      const t = await Terminado.crear(prueba, e);
      const respuestas = await Promise.all([
        t.opinar('vive'),
        t.opinar('arrienda'),
        t.opinar('vive'),
        t.opinar('arrienda'),
      ]);
      expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      const guardadas = await prueba.prisma.opinion.findMany({
        where: { contrato_id: t.id },
      });
      expect(guardadas).toHaveLength(2);
      expect(guardadas.every((o) => o.publicada_en !== null)).toBe(true);
      expect(await t.avisos('vive')).toHaveLength(1);
      expect(
        (await t.avisos('arrienda')).filter((a) => a.contrato_id === t.id),
      ).toHaveLength(1);
    }
  });

  it('a los 14 días sale sola, aunque la tarea no haya corrido; la tarea la marca y avisa una vez', async () => {
    const t = await Terminado.crear(prueba, e);
    const codigo = await codigoDelAnuncio(t);
    await t.opinar('vive').expect(200);
    await t.haceDias('vive', 13);
    expect(await tareas()).toMatchObject({
      estado: 'ok',
      detalle: { publicadas: 0 },
    });
    expect(await enPublico(codigo)).toEqual([]);

    await t.haceDias('vive', 14);
    expect(await enPublico(codigo)).toEqual([
      { respuestas: DEL_LUGAR, respuesta: null },
    ]);
    expect((await t.ver('arrienda')).la_de_la_otra_parte).not.toBeNull();
    expect((await t.ver('vive')).tuya!.estado).toBe('PUBLICADA');
    expect(codigoDe(await t.opinar('vive', { agua: 'MAL' }))).toBe(
      'OPINION_YA_SALIO',
    );
    expect(
      JSON.stringify((await e.get('/cuenta/mis-datos').expect(200)).body),
    ).toContain('"pregunta":"humedad","respuesta":"MAL"');

    expect(await tareas()).toMatchObject({ detalle: { publicadas: 1 } });
    expect(await tareas()).toMatchObject({ detalle: { publicadas: 0 } });
    expect(await t.avisos('vive')).toHaveLength(1);
    expect(await t.avisos('arrienda')).toHaveLength(1);
  });

  it('una que llega después de que salió la otra sale de una vez, y solo se le avisa a la otra parte', async () => {
    const t = await Terminado.crear(prueba, e);
    await t.opinar('vive').expect(200);
    await t.haceDias('vive', 14);
    await tareas();
    await t.opinar('arrienda').expect(200);
    expect((await t.ver('arrienda')).tuya!.estado).toBe('PUBLICADA');
    expect((await t.ver('vive')).la_de_la_otra_parte).not.toBeNull();
    expect(await t.avisos('vive')).toHaveLength(2);
    expect(await t.avisos('arrienda')).toHaveLength(1);
  });

  // ---- Quién puede ----

  it.each([
    ['uno vencido', {}, null],
    [
      'uno en curso',
      { estado: 'ACTIVO', fecha_fin: new Date(enDias(30)) },
      'SIGUE_EN_CURSO',
    ],
    [
      'uno por empezar',
      {
        estado: 'PROGRAMADO',
        fecha_inicio: new Date(enDias(5)),
        fecha_fin: new Date(enDias(300)),
      },
      'SIGUE_EN_CURSO',
    ],
    ['uno corto', { fecha_inicio: new Date(enDias(-90)) }, 'MUY_CORTO'],
    [
      'uno de un año que terminó antes, al segundo mes',
      {
        estado: 'TERMINADO_ANTICIPADAMENTE',
        fecha_inicio: new Date(enDias(-70)),
        fecha_fin: new Date(enDias(295)),
        terminacionAnticipadaConfirmadaEn: new Date(),
        terminacion_fecha_efectiva: new Date(enDias(-5)),
      },
      'MUY_CORTO',
    ],
    [
      'uno de un año que terminó antes, al sexto mes',
      {
        estado: 'TERMINADO_ANTICIPADAMENTE',
        fecha_inicio: new Date(enDias(-190)),
        fecha_fin: new Date(enDias(175)),
        terminacionAnticipadaConfirmadaEn: new Date(),
        terminacion_fecha_efectiva: new Date(enDias(-5)),
      },
      null,
    ],
    ['el día 60', { fecha_fin: new Date(enDias(-60)) }, null],
    ['el día 61', { fecha_fin: new Date(enDias(-61)) }, 'PASO_EL_PLAZO'],
  ] as const)('%s: por_que_no es %s', async (_, datos, motivo) => {
    const t = await Terminado.crear(prueba, e, datos);
    for (const lado of ['vive', 'arrienda'] as const) {
      expect(await t.ver(lado)).toMatchObject({
        puedes_opinar: motivo === null,
        por_que_no: motivo,
      });
      const r = await t.opinar(lado).expect(motivo === null ? 200 : 409);
      if (motivo) expect(codigoDe(r)).toBe(motivo);
    }
  });

  it('sin que quien vivió ahí tenga su cuenta en ese arriendo, nadie opina', async () => {
    const t = await Terminado.crear(prueba, e, { vinculado_en: null });
    await t.get('vive', '/opinion').expect(404);
    await t.opinar('vive').expect(404);
    expect((await t.ver('arrienda')).por_que_no).toBe('SIN_CUENTA');
    expect(codigoDe(await t.opinar('arrienda').expect(409))).toBe('SIN_CUENTA');

    const cerrada = await Terminado.crear(prueba, e);
    await prueba.prisma.inquilino.update({
      where: { id: cerrada.persona.id },
      data: { baja_en: new Date() },
    });
    expect(codigoDe(await cerrada.opinar('arrienda').expect(409))).toBe(
      'SIN_CUENTA',
    );
  });

  it('un arriendo ajeno o que no existe es el mismo 404, y cada rol solo entra por su lado', async () => {
    const t = await Terminado.crear(prueba, e);
    const otro = await Escenario.crear(prueba.app, 'Otra Cuenta');
    const otra = await quienBusca(e);
    const ajenas = [
      await otro.get(`/contratos/${t.id}/opinion`),
      await otro.post(`/contratos/${t.id}/opinion`, DEL_ARRIENDO),
      await otro.post(`/contratos/${t.id}/opinion/retirar`),
      await otro.post(`/contratos/${t.id}/opinion/respuesta`, {
        texto: 'Hola',
      }),
      await otro.get(`/contratos/${otra.id}/opinion`),
      await e.get(`/inquilino/contratos/${t.id}/opinion`, otra.token),
      await e.post(
        `/inquilino/contratos/${t.id}/opinion`,
        DEL_LUGAR,
        otra.token,
      ),
    ];
    expect(new Set(ajenas.map((r) => `${r.status} ${r.text}`)).size).toBe(1);
    expect(ajenas[0].status).toBe(404);
    await e.get(`/contratos/${t.id}/opinion`, t.persona.token).expect(401);
    await e.get(`/inquilino/contratos/${t.id}/opinion`).expect(401);
  });

  it('las respuestas son cerradas: vacías, de la otra parte, sobre los pagos o con números no se aceptan', async () => {
    const t = await Terminado.crear(prueba, e);
    expect(codigoDe(await t.opinar('vive', {}).expect(400))).toBe(
      'SIN_RESPUESTAS',
    );
    await t.opinar('vive', { agua: null, ruido: null }).expect(400);
    await t.opinar('vive', { agua: 5 }).expect(400);
    await t.opinar('vive', { agua: 'EXCELENTE' }).expect(400);
    await t.opinar('vive', { agua: 'BIEN', convivencia: 'MAL' }).expect(400);
    await t.opinar('arrienda', { ...DEL_ARRIENDO, pagos: 'MAL' }).expect(400);
    expect(await prueba.prisma.opinion.count()).toBe(0);
    // Con una sola basta, y la que no llega queda sin responder.
    await t.opinar('vive', DEL_LUGAR).expect(200);
    await t.opinar('vive', { ruido: 'MAL' }).expect(200);
    expect((await t.ver('vive')).tuya!.respuestas).toEqual({
      agua: null,
      humedad: null,
      ruido: 'MAL',
      seguridad: null,
      arreglos: null,
    });
  });

  // ---- Retirar ----

  it('se puede retirar antes y después de salir, deja de verse en todas partes y no se vuelve a opinar', async () => {
    const t = await Terminado.crear(prueba, e);
    const codigo = await codigoDelAnuncio(t);
    expect(codigoDe(await t.retirar('vive').expect(404))).toBe('SIN_OPINION');
    await t.opinar('vive').expect(200);
    await t.opinar('arrienda').expect(200);
    await t.responder('Ya se arregló.').expect(200);
    expect(await enPublico(codigo)).toHaveLength(1);

    expect((await t.retirar('vive').expect(200)).body).toMatchObject({
      tuya: {
        estado: 'RETIRADA',
        la_puedes_cambiar: false,
        la_puedes_retirar: false,
      },
      te_respondieron: null,
      // La de la otra parte no se retira con ella.
      la_de_la_otra_parte: { respuestas: DEL_ARRIENDO },
    });
    await t.retirar('vive').expect(200);
    expect(await enPublico(codigo)).toEqual([]);
    expect((await t.ver('arrienda')).la_de_la_otra_parte).toBeNull();
    expect(codigoDe(await t.responder('Ya se arregló.').expect(404))).toBe(
      'SIN_OPINION',
    );
    expect(codigoDe(await t.opinar('vive').expect(409))).toBe(
      'OPINION_RETIRADA',
    );
    expect(
      JSON.stringify((await e.get('/cuenta/mis-datos').expect(200)).body),
    ).not.toContain('"pregunta":"humedad"');
    expect(
      await prueba.prisma.hecho.count({ where: { tipo: 'OPINION_RETIRADA' } }),
    ).toBe(1);

    // Antes de salir: la otra queda esperando sus propios 14 días.
    const u = await Terminado.crear(prueba, e);
    await u.opinar('arrienda').expect(200);
    await u.retirar('arrienda').expect(200);
    await u.opinar('vive').expect(200);
    expect((await u.ver('vive')).tuya!.estado).toBe('ESPERANDO');
    expect(codigoDe(await u.opinar('arrienda').expect(409))).toBe(
      'OPINION_RETIRADA',
    );
  });

  // ---- Responder ----

  it('quien arrienda responde una vez, con la regla de los textos públicos, y le llega a quien opinó', async () => {
    const t = await Terminado.crear(prueba, e);
    await t.opinar('vive').expect(200);
    expect(codigoDe(await t.responder('Gracias').expect(404))).toBe(
      'SIN_OPINION',
    );
    await t.opinar('arrienda').expect(200);
    for (const texto of [
      'Escríbeme al 300 123 45 67',
      'Es en la Calle 45 # 12-30',
      'Mira www.misitio.com',
    ]) {
      const r = await t.responder(texto).expect(400);
      expect(codigoDe(r)).toBe('TEXTO_CON_DATOS');
    }
    await t.responder('   ').expect(400);
    await t.responder('a'.repeat(301)).expect(400);

    const texto = `Se cambió la tubería en marzo. ${'a'.repeat(269)}`;
    expect(texto).toHaveLength(300);
    expect((await t.responder(texto).expect(200)).body).toMatchObject({
      la_de_la_otra_parte: { respuesta: texto, puedes_responder: false },
    });
    await t.responder(texto).expect(200);
    expect(codigoDe(await t.responder('Otra cosa').expect(409))).toBe(
      'YA_RESPONDISTE',
    );
    expect(await t.ver('vive')).toMatchObject({ te_respondieron: texto });
    expect((await t.avisos('vive')).map(({ tipo }) => tipo)).toEqual([
      'OPINIONES_LISTAS',
      'OPINION_RESPONDIDA',
    ]);
    expect(
      await prueba.prisma.hecho.count({
        where: { tipo: 'OPINION_RESPONDIDA', actor: 'ARRENDADOR' },
      }),
    ).toBe(1);
  });

  it('dos respuestas distintas a la vez: queda una', async () => {
    const t = await Terminado.crear(prueba, e);
    await t.opinar('vive').expect(200);
    await t.opinar('arrienda').expect(200);
    const estados = (
      await Promise.all([t.responder('Una'), t.responder('Dos')])
    ).map((r) => r.status);
    expect(estados.sort()).toEqual([200, 409]);
  });

  // ---- En público ----

  it('en el anuncio salen las del lugar, sin nombres, fechas, ids, totales ni orden de llegada', async () => {
    const t = await Terminado.crear(prueba, e);
    const codigo = await codigoDelAnuncio(t);
    expect(await enPublico(codigo)).toEqual([]);
    const combinaciones = [
      { agua: 'MAL', ruido: 'BIEN' },
      { agua: 'BIEN', ruido: 'MAL' },
      { agua: 'REGULAR' },
      { agua: 'BIEN', ruido: 'BIEN' },
    ];
    const arriendos: Terminado[] = [];
    for (const respuestas of combinaciones) {
      const u = await Terminado.crear(prueba, e, { unidadId: t.unidadId });
      await u.opinar('vive', respuestas).expect(200);
      await u.opinar('arrienda').expect(200);
      arriendos.push(u);
    }
    const antes = await publicas(codigo).expect(200);
    const { opiniones } = antes.body as OpinionesDelLugarDto;
    expect(Object.keys(antes.body as object)).toEqual(['opiniones']);
    expect(opiniones.map((o) => o.respuestas.agua)).toEqual([
      'BIEN',
      'BIEN',
      'MAL',
      'REGULAR',
    ]);
    for (const opinion of opiniones) {
      expect(Object.keys(opinion)).toEqual(['respuestas', 'respuesta']);
      expect(Object.keys(opinion.respuestas)).toEqual(Object.keys(DEL_LUGAR));
    }
    expect(antes.text).not.toMatch(/\d/);
    for (const palabra of QUIEN_VIVIO.split(' ')) {
      expect(antes.text).not.toContain(palabra);
    }
    // El orden no depende de cuándo llegó cada una ni de cómo las guarde la base.
    await prueba.prisma.opinion.updateMany({
      where: { contrato_id: arriendos[0].id },
      data: { enviada_en: new Date(0), publicada_en: new Date(0) },
    });
    expect((await publicas(codigo)).text).toBe(antes.text);
    // Lo que opinó quien arrienda de cada persona no sale en ninguna parte.
    expect(antes.text).not.toContain('convivencia');
  });

  it('son del lugar y no del anuncio, y con el anuncio sin verse no salen', async () => {
    const t = await Terminado.crear(prueba, e);
    await t.opinar('vive').expect(200);
    await t.opinar('arrienda').expect(200);
    const donde = { unidad_id: t.unidadId };
    const codigo = await codigoDelAnuncio(t);
    const estado = (data: object) =>
      prueba.prisma.anuncio.updateMany({ where: donde, data });
    await estado({ estado: 'PAUSADO' });
    const pausado = await publicas(codigo).expect(404);
    const inventado = await publicas('ZZZZZZZZ').expect(404);
    const delMismo = await request(prueba.app.getHttpServer()).get(
      `/portal/anuncios/${codigo}`,
    );
    expect(pausado.text).toBe(delMismo.text);
    expect(inventado.text).toBe(delMismo.text);

    await estado({
      estado: 'CERRADO',
      cerrado_en: new Date(),
      motivo_cierre: 'LO_QUITO',
    });
    const otro = await prueba.prisma.anuncio.create({
      data: {
        ...donde,
        arrendador_id: e.arrendadorId,
        codigo: 'K7M2QX9A',
        confirmado_en: new Date(),
        novedad_en: new Date(),
      },
    });
    expect(await enPublico(otro.codigo)).toHaveLength(1);

    process.env.PORTAL_ACTIVO = 'no';
    try {
      await publicas(otro.codigo).expect(404);
    } finally {
      delete process.env.PORTAL_ACTIVO;
    }
  });

  it('te pueden reconocer solo si nadie más ha vivido ahí', async () => {
    const t = await Terminado.crear(prueba, e);
    const puede = async () => (await t.ver('vive')).te_pueden_reconocer;
    expect(await puede()).toBe(true);
    // Otro arriendo de la misma persona, uno que se canceló y uno que no ha empezado no son otra persona que vivió ahí.
    await Terminado.crear(prueba, e, {
      unidadId: t.unidadId,
      persona: t.persona,
    });
    await Terminado.crear(prueba, e, {
      unidadId: t.unidadId,
      estado: 'CANCELADO',
    });
    await Terminado.crear(prueba, e, {
      unidadId: t.unidadId,
      estado: 'PROGRAMADO',
      fecha_inicio: new Date(enDias(5)),
      fecha_fin: new Date(enDias(300)),
    });
    expect(await puede()).toBe(true);
    await Terminado.crear(prueba, e, { unidadId: t.unidadId });
    expect(await puede()).toBe(false);
    expect(await t.ver('arrienda')).not.toHaveProperty('te_pueden_reconocer');
  });

  // ---- Lo que no cambia ----

  it('opinar no cambia la cuenta, y un desacuerdo abierto no lo impide', async () => {
    const t = await Terminado.crear(prueba, e);
    const pago = await prueba.prisma.pago.create({
      data: {
        contrato_id: t.id,
        arrendador_id: e.arrendadorId,
        periodo: new Date(`${enDias(-60).slice(0, 7)}-01`),
        monto_centavos: 1_000_000,
        fecha_reportada: new Date(enDias(-58)),
        estado: 'RECHAZADO',
      },
    });
    await prueba.prisma.desacuerdo.create({
      data: {
        contrato_id: t.id,
        pago_id: pago.id,
        tipo: 'NO_LO_RECIBI',
        abierto_por: 'ARRENDADOR',
      },
    });
    const cuenta = async () =>
      [
        await e.get(`/contratos/${t.id}/estado-cuenta`),
        await e.get('/arrendadores/panel'),
        await t.get('vive', '/estado-cuenta'),
      ].map((r) => `${r.status} ${r.text}`);
    const antes = await cuenta();
    await t.opinar('vive').expect(200);
    await t.opinar('arrienda').expect(200);
    expect(await cuenta()).toEqual(antes);
  });

  it('si quien vivió ahí cierra su cuenta mientras opinan, no queda nada sobre esa persona; lo suyo del lugar sale sin dueño', async () => {
    for (let vuelta = 0; vuelta < 4; vuelta += 1) {
      const t = await Terminado.crear(prueba, e);
      await t.opinar('vive').expect(200);
      const [opinar, baja] = await Promise.all([
        t.opinar('arrienda'),
        e.post(
          '/cuenta/baja',
          { contrasena: 'clave1234', entiendo: true },
          t.persona.token,
        ),
      ]);
      expect([200, 409]).toContain(opinar.status);
      expect(baja.status).toBe(200);
      await t.haceDias('vive', 14);
      await tareas();
      const quedan = await prueba.prisma.opinion.findMany({
        where: { contrato_id: t.id },
      });
      expect(quedan.map(({ autor }) => autor)).toEqual(['INQUILINO']);
      expect(quedan[0].publicada_en).not.toBeNull();
      expect(await enPublico(await codigoDelAnuncio(t))).toHaveLength(1);
      // A una cuenta cerrada no se le avisa.
      expect(
        (await t.avisos('vive')).filter(() => opinar.status === 409),
      ).toEqual([]);
    }
  });

  it('ninguna respuesta trae un número que sirva de puntaje', () => {
    expect(Object.values(RespuestaOpinion)).toEqual(['BIEN', 'REGULAR', 'MAL']);
  });
});
