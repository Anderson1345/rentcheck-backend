import { type Prisma, TipoHecho } from '@prisma/client';
import {
  CELULAR_DE_QUIEN_ARRIENDA,
  CELULAR_DE_QUIEN_BUSCA,
  Conversando,
  HORA_MS,
  RECIBE,
} from './conversacion.datos';
import {
  anuncioPublicado,
  LUGAR_PRIVADO,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

const SECRETO = 'secreto-de-prueba-portal-hechos';
const TITULO = 'Remanso de Bochica';
const DESCRIPCION = 'Le entra el sol de la mañana';
const MENSAJE = 'Buenas, me interesa verlo el sábado';
const TEXTO_DE_REPORTE = 'Fui hasta allá y no había nada';
const EXPLICACION = 'Ese día estaba cerrado por arreglos';
const NOTA = 'Se revisaron las fotos';

/** Todo lo que puede traer cada hecho del portal, en `antes` y en `despues`. Ni una llave más. */
const FORMA: Partial<Record<TipoHecho, [string[], string[]]>> = {
  ANUNCIO_PUBLICADO: [[], ['anuncio', 'unidad']],
  ANUNCIO_CAMBIADO: [[], ['anuncio', 'campos']],
  ANUNCIO_PAUSADO: [[], ['anuncio']],
  ANUNCIO_ACTIVADO: [[], ['anuncio']],
  ANUNCIO_CONFIRMADO: [[], ['anuncio']],
  ANUNCIO_OCULTO: [[], ['anuncio']],
  ANUNCIO_REVISADO: [[], ['anuncio', 'resultado']],
  ANUNCIO_CERRADO: [[], ['anuncio', 'motivo']],
  CONVERSACION_ABIERTA: [[], ['conversacion']],
  CONVERSACION_CERRADA: [[], ['conversacion', 'motivo']],
  WHATSAPP_COMPARTIDO: [[], ['conversacion']],
  VISITA_PROPUESTA: [[], ['conversacion', 'horarios']],
  VISITA_CAMBIO_ESTADO: [['estado'], ['conversacion', 'estado']],
};
const DEL_PORTAL = /^(ANUNCIO|CONVERSACION|VISITA|WHATSAPP)_/;

// La otra mitad de «ningún hecho lleva datos personales» de test/hechos.e2e-spec.ts.
describe('Los hechos del portal (BK3 H9)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  const antes = process.env.TAREAS_SECRET;

  beforeAll(async () => {
    process.env.TAREAS_SECRET = SECRETO;
    prueba = await levantarApp();
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });
  afterAll(async () => {
    if (antes === undefined) delete process.env.TAREAS_SECRET;
    else process.env.TAREAS_SECRET = antes;
    await prueba.cerrar();
  });

  /** Pasa por todos: publica, cambia, conversa, visita, se oculta, se revisa y se cierra. */
  async function todos(): Promise<void> {
    const lugar = await unidadConFicha(e);
    const id = idDe(
      await e
        .post(`${lugar.ruta}/anuncio`, {
          titulo: TITULO,
          descripcion: DESCRIPCION,
        })
        .expect(201),
    );
    const { codigo } = await prueba.prisma.anuncio.findUniqueOrThrow({
      where: { id },
    });
    const anuncio = { ...lugar, id, codigo };
    await e
      .patch(`/anuncios/${id}`, { descripcion: `${DESCRIPCION}.` })
      .expect(200);
    await e.post(`/anuncios/${id}/pausar`).expect(200);
    await e.post(`/anuncios/${id}/activar`).expect(200);
    // Activar ya confirma, y dos veces el mismo día cuenta una: la última fue hace dos días.
    await prueba.prisma.anuncio.update({
      where: { id },
      data: { confirmado_en: new Date(Date.now() - 48 * HORA_MS) },
    });
    await e.post(`/anuncios/${id}/sigue-libre`).expect(200);

    const c = await Conversando.crear(prueba, e, { anuncio, mensaje: MENSAJE });
    await c.escribir('arrienda', MENSAJE).expect(201);
    await c.post('busca', '/whatsapp').expect(200);
    await c.cancelar('busca', await c.confirmada()).expect(200);
    await c.post('arrienda', '/cerrar').expect(200);

    for (let i = 0; i < 3; i += 1) {
      const { token } = await quienBusca(e);
      await e
        .post(
          `/portal/anuncios/${codigo}/reportar`,
          { motivo: 'NO_EXISTE', texto: TEXTO_DE_REPORTE },
          token,
        )
        .expect(201);
    }
    await e
      .post(`/anuncios/${id}/explicacion`, { texto: EXPLICACION })
      .expect(201);
    const reporte = await prueba.prisma.reporteAnuncio.findFirstOrThrow({
      where: { anuncio_id: id },
    });
    await e
      .post(`/interno/reportes/${reporte.id}/resolver`, {
        resultado: 'DESCARTADO',
        nota: NOTA,
      })
      .set('X-Tareas-Secret', SECRETO)
      .expect(200);
    await e.post(`/anuncios/${id}/quitar`).expect(200);
  }

  it('cada tipo trae solo lo que dice su forma: ni nombres, ni textos, ni celulares, ni dónde es', async () => {
    await todos();
    const hechos = await prueba.prisma.hecho.findMany({
      where: { tipo: { in: Object.keys(FORMA) as TipoHecho[] } },
    });

    const tipos = Object.values(TipoHecho).filter((t) => DEL_PORTAL.test(t));
    expect(Object.keys(FORMA).sort()).toEqual([...tipos].sort());
    const vistos = new Set(hechos.map(({ tipo }) => tipo));
    expect(tipos.filter((t) => !vistos.has(t))).toEqual([]);

    const llaves = (lado: Prisma.JsonValue) =>
      Object.keys((lado as Prisma.JsonObject | null) ?? {}).sort();
    const { codigo } = await prueba.prisma.anuncio.findFirstOrThrow();
    const cuentas = await prueba.prisma.inquilino.findMany();
    const privados = [
      ...Object.values(LUGAR_PRIVADO).map(String),
      ...cuentas.flatMap(({ id, nombre, correo }) => [
        id,
        nombre,
        correo ?? nombre,
      ]),
      'Rosalba',
      RECIBE,
      CELULAR_DE_QUIEN_ARRIENDA,
      CELULAR_DE_QUIEN_BUSCA,
      TITULO,
      DESCRIPCION,
      MENSAJE,
      TEXTO_DE_REPORTE,
      EXPLICACION,
      NOTA,
      'NO_EXISTE',
      // El código es la dirección de la página pública: `anuncio` es su id.
      codigo,
      '@',
      '/',
    ];
    for (const { tipo, antes, despues, contrato_id, unidad_id } of hechos) {
      expect([tipo, llaves(antes), llaves(despues)]).toEqual([
        tipo,
        ...FORMA[tipo]!,
      ]);
      // Pasa antes del contrato, y la unidad se puede eliminar.
      expect([tipo, contrato_id, unidad_id]).toEqual([tipo, null, null]);
      const texto = JSON.stringify([antes, despues]);
      expect(privados.filter((p) => texto.includes(p))).toEqual([]);
    }
  });

  it('que un anuncio se oculte no dice quién reportó, ni cuántos', async () => {
    const { id, codigo } = await anuncioPublicado(e);
    for (let i = 0; i < 3; i += 1) {
      const { token } = await quienBusca(e);
      await e
        .post(
          `/portal/anuncios/${codigo}/reportar`,
          { motivo: 'PIDE_PLATA_ANTES' },
          token,
        )
        .expect(201);
    }
    const [hecho, ...mas] = await prueba.prisma.hecho.findMany({
      where: { despues: { path: ['anuncio'], equals: id } },
    });
    expect(mas).toEqual([]);
    expect(hecho).toMatchObject({
      tipo: 'ANUNCIO_OCULTO',
      actor_id: null,
      antes: null,
      despues: { anuncio: id },
    });
  });

  it('perdonar un cobro lleva solo el valor, en el contrato', async () => {
    const v = await e.existenteVinculado();
    const arreglo = idDe(
      await e
        .subir('/solicitudes-mantenimiento', v.inquilino)
        .field('unidadId', v.contrato.unidad.id)
        .field('descripcion', 'Se dañó la chapa')
        .field('urgencia', 'MEDIO')
        .expect(201),
    );
    const ruta = `/solicitudes-mantenimiento/${arreglo}`;
    await e.patch(ruta, { costo_centavos: 300_000 }).expect(200);
    const { cobros } = (
      await e
        .post(`${ruta}/cobros`, {
          valor_centavos: 300_000,
          motivo: 'Fue un golpe',
        })
        .expect(201)
    ).body as { cobros: { id: string }[] };
    await e
      .post(
        `/inquilino/solicitudes/${arreglo}/cobros/${cobros[0].id}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    await e
      .post(`${ruta}/cobros/${cobros[0].id}/perdonar`, { entiendo: true })
      .expect(200);
    const hechos = await prueba.prisma.hecho.findMany({
      where: { tipo: 'COBRO_ARREGLO_PERDONADO' },
    });
    expect(hechos).toEqual([
      expect.objectContaining({
        contrato_id: v.id,
        antes: null,
        despues: { valor_centavos: 300_000 },
      }),
    ]);
  });
});
