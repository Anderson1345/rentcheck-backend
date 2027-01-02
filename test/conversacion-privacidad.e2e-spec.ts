import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import {
  CELULAR_DE_QUIEN_ARRIENDA,
  CELULAR_DE_QUIEN_BUSCA,
  Conversando,
  type Detalle,
  enHoras,
  RECIBE,
  yaPaso,
} from './conversacion.datos';
import { LUGAR_PRIVADO } from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

/** Lo que solo se ve con la visita confirmada. */
const DEL_LUGAR = [
  LUGAR_PRIVADO.direccion,
  LUGAR_PRIVADO.unidad,
  RECIBE,
  'Gertrudis',
  'Eustaquio',
  'Transversal',
];
/** Lo que quien busca no ve nunca. */
const NUNCA = [
  LUGAR_PRIVADO.matricula_inmobiliaria,
  String(LUGAR_PRIVADO.avaluo_catastral_centavos),
  'Quintanilla',
  'arrendador-',
];

describe('Qué se ve de cada quien en una conversación (BK3 H5, R16 y R18)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let c: Conversando;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    c = await Conversando.crear(prueba, e);
  });

  /** Lo que lee quien busca, en todas partes. */
  const leerTodo = async (): Promise<string> => {
    const yo = c.persona.token;
    const { mensajes } = await c.ver('busca');
    const rutas = [
      '/inquilino/conversaciones',
      '/inquilino/conversaciones?estado=ABIERTA',
      '/inquilino/conversaciones?estado=CERRADA',
      c.ruta('busca'),
      // BK4 J4: compartir y quitar responden esto mismo.
      c.ruta('busca', '/historial'),
      '/inquilino/historial',
      c.ruta('busca', `?despues_de=${mensajes[0].id}`),
      c.ruta('busca', `?cursor=${mensajes.at(-1)!.id}`),
      '/inquilino/alertas',
      `/portal/anuncios/${c.anuncio.codigo}`,
      '/portal/anuncios',
      '/inquilino/guardados',
    ];
    const cuerpos: unknown[] = [];
    for (const ruta of rutas) {
      const { status, body } = (await e.get(ruta, yo)) as {
        status: number;
        body: unknown;
      };
      expect([ruta, status]).toEqual([ruta, 200]);
      cuerpos.push(body);
    }
    return JSON.stringify(cuerpos);
  };
  /** Lo que queda escrito para siempre: ni confirmada la visita puede decir dónde es. */
  const loEscrito = async (): Promise<string> =>
    JSON.stringify([
      await prueba.prisma.alerta.findMany({
        where: { inquilino_id: c.persona.id },
        select: { mensaje: true },
      }),
      await prueba.prisma.hecho.findMany({
        select: { antes: true, despues: true },
      }),
    ]);
  const loQueTrae = (texto: string, prohibido: string[]) =>
    prohibido.filter((dato) => texto.includes(dato));

  it('quien busca ve el lugar solo mientras la visita está confirmada, en todas las rutas, alertas y hechos', async () => {
    const respuestas: string[] = [];
    /** Hace algo, mira la respuesta y lee todo lo demás. */
    const paso = async (
      que: string,
      hacer: () => PromiseLike<{ status: number; body: unknown }>,
      seVe: boolean,
    ) => {
      const { status, body } = await hacer();
      expect([que, status < 300]).toEqual([que, true]);
      const leido = await leerTodo();
      expect([que, loQueTrae(leido, DEL_LUGAR).length > 0]).toEqual([
        que,
        seVe,
      ]);
      const suya = JSON.stringify(body);
      if (!seVe && que.startsWith('busca')) {
        expect([que, loQueTrae(suya, DEL_LUGAR)]).toEqual([que, []]);
      }
      const nunca = [...NUNCA, CELULAR_DE_QUIEN_ARRIENDA];
      expect([que, loQueTrae(leido, nunca)]).toEqual([que, []]);
      if (que.startsWith('busca')) {
        expect([que, loQueTrae(suya, nunca)]).toEqual([que, []]);
      }
      expect([que, loQueTrae(await loEscrito(), DEL_LUGAR)]).toEqual([que, []]);
      respuestas.push(suya);
    };

    await paso('busca: escribe', () => c.escribir('busca', 'Hola'), false);
    await paso('arrienda: escribe', () => c.escribir('arrienda', 'Sí'), false);
    let visita = await c.propuesta();
    await paso('busca: lee', () => c.post('busca', '/leida'), false);
    await paso(
      'busca: ninguno sirve',
      () => c.post('busca', `/visitas/${visita.id}/ninguno-sirve`),
      false,
    );
    visita = await c.propuesta();
    await paso('busca: escoge', () => c.escoger(visita), true);
    expect(loQueTrae(respuestas.at(-1)!, DEL_LUGAR)).toEqual(DEL_LUGAR);
    await paso(
      'arrienda: propone otra vez',
      () => c.proponer([enHoras(30)]),
      false,
    );
    visita = (await c.ver('busca')).visita!;
    await paso('busca: escoge la nueva', () => c.escoger(visita), true);
    await paso('busca: cancela', () => c.cancelar('busca', visita), false);
    visita = await c.confirmada();
    await yaPaso(prueba, visita.id);
    await paso(
      'arrienda: no vino',
      () => c.post('arrienda', `/visitas/${visita.id}/no-vino`),
      false,
    );
    visita = await c.confirmada();
    await paso(
      'arrienda: cancela',
      () => c.cancelar('arrienda', visita),
      false,
    );
    await c.confirmada();
    await paso('busca: comparte', () => c.post('busca', '/whatsapp'), true);
    await paso('busca: cierra', () => c.post('busca', '/cerrar'), false);
  });

  it('la prueba anterior recorre todas las rutas de quien busca', () => {
    const { paths } = SwaggerModule.createDocument(
      prueba.app,
      new DocumentBuilder().build(),
    );
    const rutas = Object.entries(paths)
      .flatMap(([ruta, metodos]) =>
        Object.keys(metodos).map((metodo) => `${metodo} ${ruta}`),
      )
      .filter((r) => /preguntar$|\/inquilino\/conversaciones/.test(r));
    // Una ruta nueva se agrega aquí y en el recorrido de arriba.
    expect(rutas.sort()).toEqual([
      'delete /inquilino/conversaciones/{id}/bloqueo',
      'delete /inquilino/conversaciones/{id}/historial',
      'get /inquilino/conversaciones',
      'get /inquilino/conversaciones/{id}',
      // Estas dos, en conversacion-contrato: aquí no hay contrato.
      'get /inquilino/conversaciones/{id}/contrato',
      'get /inquilino/conversaciones/{id}/historial',
      'post /inquilino/conversaciones/{id}/aceptar-contrato',
      'post /inquilino/conversaciones/{id}/bloqueo',
      'post /inquilino/conversaciones/{id}/cerrar',
      'post /inquilino/conversaciones/{id}/historial',
      'post /inquilino/conversaciones/{id}/leida',
      'post /inquilino/conversaciones/{id}/mensajes',
      'post /inquilino/conversaciones/{id}/visitas/{visitaId}/cancelar',
      'post /inquilino/conversaciones/{id}/visitas/{visitaId}/escoger',
      'post /inquilino/conversaciones/{id}/visitas/{visitaId}/ninguno-sirve',
      'post /inquilino/conversaciones/{id}/whatsapp',
      'post /portal/anuncios/{codigo}/preguntar',
    ]);
  });

  it('quien arrienda ve el primer nombre y la presentación: ni apellido, ni correo, ni celular', async () => {
    const { quien_busca } = await c.ver('arrienda');
    expect(quien_busca).toEqual({
      nombre: 'Hermenegildo',
      personas: 2,
      mascota: 'GATO',
      codeudor: 'LO_BUSCO',
      mudanza_desde: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
    });
    await c.confirmada();
    const leido = JSON.stringify([
      (await e.get('/conversaciones').expect(200)).body,
      await c.ver('arrienda'),
      (await e.get('/alertas/feed').expect(200)).body,
      await c.avisos('arrienda'),
    ]);
    expect(
      loQueTrae(leido, [
        'Tibaduiza',
        c.persona.correo,
        c.persona.id,
        CELULAR_DE_QUIEN_BUSCA,
      ]),
    ).toEqual([]);
  });

  it('un nombre que no es un nombre no pasa', async () => {
    await prueba.prisma.inquilino.update({
      where: { id: c.persona.id },
      data: { nombre: '3167778899 llámame' },
    });
    expect((await c.ver('arrienda')).quien_busca.nombre).toBe('Quien busca');
  });

  describe('compartir el WhatsApp', () => {
    it('cada quien el suyo y solo en esa conversación; antes no se dice que existe', async () => {
      const otra = await Conversando.crear(prueba, e, { persona: c.persona });
      const antes = await c.ver('busca');
      expect(antes).toMatchObject({
        whatsapp: null,
        compartiste_whatsapp: false,
      });
      const r = await c.post('arrienda', '/whatsapp').expect(200);
      expect(r.body).toMatchObject({
        whatsapp: null,
        compartiste_whatsapp: true,
      });
      expect((await c.ver('busca')).whatsapp).toBe(CELULAR_DE_QUIEN_ARRIENDA);
      expect((await c.ver('arrienda')).whatsapp).toBeNull();
      const deOtra = JSON.stringify([
        await otra.ver('busca'),
        await otra.ver('arrienda'),
      ]);
      expect(
        loQueTrae(deOtra, [CELULAR_DE_QUIEN_ARRIENDA, CELULAR_DE_QUIEN_BUSCA]),
      ).toEqual([]);
      // El otro lado no se entera de que falta el suyo.
      expect((await otra.ver('busca')).whatsapp).toBeNull();
      await c.post('busca', '/whatsapp').expect(200);
      expect((await c.ver('arrienda')).whatsapp).toBe(CELULAR_DE_QUIEN_BUSCA);
    });

    it('es el celular de hoy; repetirlo, también a la vez, deja un hecho y un aviso', async () => {
      await c.post('busca', '/leida').expect(200);
      const estados = await Promise.all(
        [1, 2, 3].map(() =>
          c.post('arrienda', '/whatsapp').then(({ status }) => status),
        ),
      );
      expect(estados).toEqual([200, 200, 200]);
      expect(await c.hechos()).toEqual([
        'CONVERSACION_ABIERTA',
        'WHATSAPP_COMPARTIDO',
      ]);
      expect((await c.avisos('busca')).map(({ tipo }) => tipo)).toEqual([
        'WHATSAPP_COMPARTIDO',
      ]);
      await prueba.prisma.arrendador.update({
        where: { id: e.arrendadorId },
        data: { telefono: '3119998877' },
      });
      expect((await c.ver('busca')).whatsapp).toBe('3119998877');
    });

    it('sin celular en la cuenta, 409 y no queda compartido', async () => {
      await prueba.prisma.inquilino.update({
        where: { id: c.persona.id },
        data: { telefono: null },
      });
      const r = await c.post('busca', '/whatsapp').expect(409);
      expect(r.body).toMatchObject({ codigo: 'SIN_CELULAR' });
      expect((await c.ver('busca')).compartiste_whatsapp).toBe(false);
    });
  });

  it('un mensaje de quien cerró su cuenta dice «Mensaje borrado»', async () => {
    await prueba.prisma.mensajeConversacion.updateMany({
      data: { texto: null },
    });
    await prueba.prisma.inquilino.update({
      where: { id: c.persona.id },
      data: { nombre: 'Cuenta cerrada', baja_en: new Date() },
    });
    const detalle: Detalle = await c.ver('arrienda');
    expect(detalle.mensajes).toMatchObject([
      { texto: 'Mensaje borrado', borrado: true, mio: false },
    ]);
    expect(detalle.quien_busca.nombre).toBe('Cuenta cerrada');
    // A una cuenta cerrada no se le escribe.
    const r = await c.escribir('arrienda', 'Hola').expect(409);
    expect(r.body).toMatchObject({ codigo: 'NO_PUEDES_ESCRIBIR' });
  });
});
