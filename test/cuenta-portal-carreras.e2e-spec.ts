import type { RolSolicitante } from '@prisma/client';
import { Conversando, elDia, pregunta, RECIBE } from './conversacion.datos';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

const CLAVE = { ARRENDADOR: 'clave123', INQUILINO: 'clave1234' } as const;
const RONDAS = 6;
const pausa = (ms: number) => new Promise((listo) => setTimeout(listo, ms));

/**
 * Carreras de verdad: la baja comprueba la contraseña (unos 60 ms) y emite documentos antes de bloquear nada, así que lo
 * otro se reparte en ese rato y después. Nada puede dar 5xx, ni quedar algo abierto o escrito por una cuenta cerrada.
 */
describe('Cerrar la cuenta mientras pasa algo en el portal (BK3 H8)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
    // Un solo servidor: si no, cada petición abre y cierra el suyo y las que van a la vez se cortan.
    await prueba.app.listen(0);
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  const baja = (rol: RolSolicitante, token: string) =>
    e
      .post('/cuenta/baja', { contrasena: CLAVE[rol], entiendo: true }, token)
      .then(({ status }) => status);
  /** Lo mismo muchas veces, repartido en `ms`. */
  const aCadaRato = (
    veces: number,
    ms: number,
    hacer: (i: number) => PromiseLike<{ status: number }>,
  ) =>
    Promise.all(
      Array.from({ length: veces }, async (_, i) => {
        await pausa((ms * i) / veces + Math.random() * 5);
        return (await hacer(i)).status;
      }),
    );
  const sinFallas = (estados: number[]) =>
    expect(estados.filter((estado) => estado >= 500)).toEqual([]);

  /** Lo que tiene que ser cierto de una cuenta cerrada, llegue como llegue lo demás. */
  const nadaQueda = async (rol: RolSolicitante, id: string) => {
    const { prisma } = prueba;
    const suya =
      rol === 'ARRENDADOR'
        ? { anuncio: { arrendador_id: id } }
        : { inquilino_id: id };
    expect({
      anuncios: await prisma.anuncio.count({
        where:
          rol === 'ARRENDADOR'
            ? {
                arrendador_id: id,
                OR: [{ cerrado_en: null }, { titulo: { not: null } }],
              }
            : { id: { in: [] } },
      }),
      conversaciones: await prisma.conversacion.count({
        where: { ...suya, estado: 'ABIERTA' },
      }),
      visitas: await prisma.visita.count({
        where: {
          conversacion: suya,
          estado: { in: ['PROPUESTA', 'CONFIRMADA'] },
        },
      }),
      mensajes: await prisma.mensajeConversacion.count({
        where: { conversacion: suya, autor: rol, texto: { not: null } },
      }),
      guardados: await prisma.anuncioGuardado.count({
        where: { inquilino_id: id },
      }),
      busquedas: await prisma.busquedaGuardada.count({
        where: { inquilino_id: id },
      }),
      bloqueos: await prisma.bloqueo.count({
        where: {
          OR: [{ arrendador_id: id }, { inquilino_id: id }],
          bloqueado_por: rol,
        },
      }),
    }).toEqual({
      anuncios: 0,
      conversaciones: 0,
      visitas: 0,
      mensajes: 0,
      guardados: 0,
      busquedas: 0,
      bloqueos: 0,
    });
  };

  it('quien arrienda: publicar varias unidades a la vez que cierra la cuenta', async () => {
    let llegaron = 0;
    for (let ronda = 0; ronda < RONDAS; ronda += 1) {
      e = await Escenario.crear(prueba.app);
      const lugares = await Promise.all(
        Array.from({ length: 5 }, () => unidadConFicha(e)),
      );
      await anuncioPublicado(e, { titulo: 'De antes' }, lugares[0]);
      const [cerrada, publicar] = await Promise.all([
        baja('ARRENDADOR', e.token),
        aCadaRato(4, 60 + ronda * 25, (i) =>
          e.post(`${lugares[i + 1].ruta}/anuncio`, { titulo: 'Nuevo' }),
        ),
      ]);
      expect(cerrada).toBe(200);
      sinFallas(publicar);
      llegaron += publicar.filter((s) => s === 201).length;
      await nadaQueda('ARRENDADOR', e.arrendadorId);
    }
    expect(llegaron).toBeGreaterThan(0);
  }, 90_000);

  it('quien arrienda: varias personas preguntan a la vez que cierra la cuenta', async () => {
    const personas = await Promise.all(
      Array.from({ length: 5 }, () => quienBusca(e)),
    );
    for (let ronda = 0; ronda < RONDAS; ronda += 1) {
      e = await Escenario.crear(prueba.app);
      const { codigo } = await anuncioPublicado(e);
      await prueba.prisma.conversacion.updateMany({
        data: { creado_en: new Date(0) },
      });
      const [cerrada, preguntar] = await Promise.all([
        baja('ARRENDADOR', e.token),
        aCadaRato(personas.length, 60 + ronda * 25, (i) =>
          e.post(
            `/portal/anuncios/${codigo}/preguntar`,
            pregunta(),
            personas[i].token,
          ),
        ),
      ]);
      expect(cerrada).toBe(200);
      sinFallas(preguntar);
      expect(preguntar.every((s) => s === 201 || s === 404)).toBe(true);
      await nadaQueda('ARRENDADOR', e.arrendadorId);
    }
  }, 90_000);

  it.each(['ARRENDADOR', 'INQUILINO'] as const)(
    '%s: los dos se escriben, proponen y se bloquean a la vez que cierra la cuenta',
    async (rol) => {
      const llegaron = [0, 0, 0, 0];
      for (let ronda = 0; ronda < RONDAS; ronda += 1) {
        e = await Escenario.crear(prueba.app);
        const c = await Conversando.crear(prueba, e);
        const otra = await Conversando.crear(prueba, e, {
          persona: c.persona,
        });
        const quien =
          rol === 'ARRENDADOR'
            ? { id: e.arrendadorId, token: e.token }
            : c.persona;
        const ms = 80 + ronda * 25;
        const [cerrada, ...lados] = await Promise.all([
          baja(rol, quien.token),
          aCadaRato(8, ms, (i) => c.escribir('arrienda', `Mensaje ${i}`)),
          aCadaRato(8, ms, (i) => otra.escribir('busca', `Mensaje ${i}`)),
          aCadaRato(3, ms, (i) =>
            otra.post('arrienda', '/visitas', {
              horarios: [elDia(i + 1).toISOString()],
              recibe: RECIBE,
            }),
          ),
          aCadaRato(2, ms, (i) =>
            e.post(
              c.ruta(i ? 'busca' : 'arrienda', '/bloqueo'),
              {},
              c.token(i ? 'busca' : 'arrienda'),
            ),
          ),
        ]);
        expect(cerrada).toBe(200);
        sinFallas(lados.flat());
        lados.forEach((estados, i) => {
          llegaron[i] += estados.filter((s) => s < 300).length;
        });
        await nadaQueda(rol, quien.id);
      }
      expect(Math.min(...llegaron)).toBeGreaterThan(0);
    },
    90_000,
  );

  it('quien busca: pregunta, guarda y pide avisos a la vez que cierra la cuenta', async () => {
    const anuncios: AnuncioDePrueba[] = [];
    const llegaron = [0, 0, 0];
    for (let i = 0; i < 4; i += 1) anuncios.push(await anuncioPublicado(e));
    for (let ronda = 0; ronda < RONDAS; ronda += 1) {
      const persona = await quienBusca(e);
      const ms = 60 + ronda * 25;
      const [cerrada, ...lo] = await Promise.all([
        baja('INQUILINO', persona.token),
        aCadaRato(4, ms, (i) =>
          e.post(
            `/portal/anuncios/${anuncios[i].codigo}/preguntar`,
            pregunta(),
            persona.token,
          ),
        ),
        aCadaRato(4, ms, (i) =>
          e.post(
            `/inquilino/guardados/${anuncios[i].codigo}`,
            {},
            persona.token,
          ),
        ),
        aCadaRato(4, ms, (i) =>
          e.post(
            '/inquilino/busquedas',
            { habitaciones_minimas: i + 1, frecuencia: 'UNA_VEZ_AL_DIA' },
            persona.token,
          ),
        ),
      ]);
      expect(cerrada).toBe(200);
      sinFallas(lo.flat());
      lo.forEach((estados, i) => {
        llegaron[i] += estados.filter((s) => s < 300).length;
      });
      await nadaQueda('INQUILINO', persona.id);
    }
    expect(Math.min(...llegaron)).toBeGreaterThan(0);
  }, 90_000);

  it('quien busca: un reporte que espera a que la cuenta se cierre no deja nada escrito', async () => {
    const { codigo } = await anuncioPublicado(e);
    const persona = await quienBusca(e);
    const reporte = await prueba.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${persona.id}::uuid FOR UPDATE`;
      const enCamino = e
        .post(
          `/portal/anuncios/${codigo}/reportar`,
          { motivo: 'OTRO', texto: 'Algo que no debe quedar' },
          persona.token,
        )
        .then(({ status }) => status);
      // Ya pasó la sesión y espera la fila de la cuenta.
      await pausa(300);
      await tx.inquilino.update({
        where: { id: persona.id },
        data: { baja_en: new Date() },
      });
      return { enCamino };
    });
    expect(await reporte.enCamino).toBe(404);
    expect(await prueba.prisma.reporteAnuncio.count()).toBe(0);
  });

  it('los dos cierran su cuenta a la vez, con el anuncio publicado y visita', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda += 1) {
      e = await Escenario.crear(prueba.app);
      const persona: QuienBusca = await quienBusca(e);
      const uno = await Conversando.crear(prueba, e, { persona });
      await uno.propuesta();
      await Conversando.crear(prueba, e, { persona });
      expect(
        await Promise.all([
          baja('ARRENDADOR', e.token),
          pausa(ronda * 6).then(() => baja('INQUILINO', persona.token)),
        ]),
      ).toEqual([200, 200]);
      await nadaQueda('ARRENDADOR', e.arrendadorId);
      await nadaQueda('INQUILINO', persona.id);
    }
  }, 90_000);

  /**
   * El cruce exacto, sin depender de la suerte: la otra petición tiene una fila suya y ya espera la cuenta, y la baja, con la
   * cuenta, llega a esa fila. PostgreSQL cancelaría a la que esperó primero: tiene que soltar la baja antes.
   */
  it.each([
    ['ARRENDADOR', 'Arrendador', 'Anuncio', 'CodigoCorreo'],
    ['INQUILINO', 'Inquilino', 'Conversacion', 'Conversacion'],
  ] as const)(
    '%s: si se traba con otra petición, la que suelta y repite es la baja; la otra termina bien',
    async (rol, cuenta, tabla, freno) => {
      const { prisma } = prueba;
      const persona = await quienBusca(e);
      const suyas = [
        await Conversando.crear(prueba, e, { persona }),
        await Conversando.crear(prueba, e, { persona }),
      ].sort((a, b) => a.id.localeCompare(b.id));
      const quien =
        rol === 'ARRENDADOR' ? { id: e.arrendadorId, token: e.token } : persona;
      let fila = suyas[1].id;
      let filaDelFreno = suyas[0].id;
      if (rol === 'ARRENDADOR') {
        // Ya cerrado: la baja no lo toca hasta tener la cuenta bloqueada.
        fila = suyas[0].anuncio.id;
        await e.post(`/anuncios/${fila}/quitar`).expect(200);
        const { correo } = await prisma.arrendador.findUniqueOrThrow({
          where: { id: quien.id },
        });
        ({ id: filaDelFreno } = await prisma.codigoCorreo.create({
          data: {
            correo,
            proposito: 'RECUPERACION',
            codigo_hash: 'x',
            expira_en: new Date(),
          },
        }));
      }
      /** Toma una fila, espera lo que se le diga y, si le toca, pide la cuenta. */
      const tomar = (
        de: string,
        id: string,
        hasta: Promise<unknown>,
        pideLaCuenta: boolean,
      ) => {
        let lista = () => {};
        const tomada = new Promise<void>((listo) => (lista = listo));
        const termina = prisma.$transaction(
          async (tx) => {
            await tx.$queryRawUnsafe(
              `SELECT id FROM "${de}" WHERE id = $1::uuid FOR UPDATE`,
              id,
            );
            lista();
            await hasta;
            if (pideLaCuenta) {
              await tx.$queryRawUnsafe(
                `SELECT id FROM "${cuenta}" WHERE id = $1::uuid FOR KEY SHARE`,
                quien.id,
              );
            }
            return 'termino bien';
          },
          { timeout: 10_000 },
        );
        return { tomada, termina };
      };
      const laBajaTieneLaCuenta = async () => {
        for (;;) {
          const libres = await prisma.$queryRawUnsafe<unknown[]>(
            `SELECT id FROM "${cuenta}" WHERE id = $1::uuid FOR KEY SHARE SKIP LOCKED`,
            quien.id,
          );
          if (libres.length === 0) return;
          await pausa(5);
        }
      };
      let bloqueada = () => {};
      const conLaCuenta = new Promise<void>((listo) => (bloqueada = listo));
      const otra = tomar(tabla, fila, conLaCuenta, true);
      const frena = tomar(
        freno,
        filaDelFreno,
        conLaCuenta.then(() => pausa(80)),
        false,
      );
      await Promise.all([otra.tomada, frena.tomada]);
      const cerrada = baja(rol, quien.token);
      await laBajaTieneLaCuenta();
      bloqueada();
      expect(await Promise.all([otra.termina, frena.termina, cerrada])).toEqual(
        ['termino bien', 'termino bien', 200],
      );
      await nadaQueda(rol, quien.id);
    },
    30_000,
  );
});
