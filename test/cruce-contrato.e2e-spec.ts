import { esperandoBloqueo } from './conversacion-contrato.datos';
import { CELULAR_DE_QUIEN_BUSCA, Conversando } from './conversacion.datos';
import {
  anuncioPublicado,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { contratoValido } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

type Json = Record<string, unknown>;
type Tx = Parameters<Parameters<AppDePrueba['prisma']['$transaction']>[0]>[0];

// Lo que encontró la revisión cruzada de H5 y H7 (BK3 H9).
describe('Contratos, cuentas y unidades que se cruzan (BK3 H9)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let cedula = 90_000_000;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  const nuevo = (unidadId: string, datos: Json = {}) =>
    e.post(
      '/contratos',
      contratoValido(unidadId, '', {
        inquilino_id: undefined,
        inquilino_nuevo: {
          nombre: 'Hermenegildo Tibaduiza',
          cedula: String((cedula += 1)),
          telefono: CELULAR_DE_QUIEN_BUSCA,
        },
        ...datos,
      }),
    );
  /** Mientras una transacción tiene `antes`, llega la petición y espera; luego hace `despues` y la suelta. */
  async function mientrasEspera(
    antes: (tx: Tx) => Promise<unknown>,
    peticion: () => PromiseLike<{ status: number }>,
    despues: (tx: Tx) => Promise<unknown>,
  ): Promise<number> {
    let respuesta!: Promise<{ status: number }>;
    await prueba.prisma.$transaction(
      async (tx) => {
        await antes(tx);
        respuesta = Promise.resolve(peticion());
        await esperandoBloqueo(prueba.prisma, 1);
        await despues(tx);
      },
      { timeout: 15_000 },
    );
    return (await respuesta).status;
  }

  describe('un contrato que no puede ser de quien preguntó', () => {
    const ver = (c: Conversando) =>
      e.get(`/inquilino/conversaciones/${c.id}/contrato`, c.persona.token);

    it('a nombre de alguien que ya tiene su cuenta: no ve el PDF de esa persona ni que existe', async () => {
      const otra = await e.vinculado();
      const { inquilino_id } = await prueba.prisma.contrato.findUniqueOrThrow({
        where: { id: otra.id },
      });
      const c = await Conversando.crear(prueba, e);
      await nuevo(c.anuncio.unidadId, {
        conversacion_id: c.id,
        inquilino_nuevo: undefined,
        inquilino_id,
      }).expect(201);
      const r = await ver(c);
      expect([r.status, (r.body as Json).codigo]).toEqual([
        404,
        'SIN_CONTRATO',
      ]);
      expect(await c.ver('busca')).toMatchObject({ contrato: null });
      expect((await c.ver('busca')).toca).not.toBe('ACEPTAR_CONTRATO');
      expect(await c.avisos('busca')).not.toContainEqual(
        expect.objectContaining({ tipo: 'CONTRATO_PARA_ACEPTAR' }),
      );
    });

    it('con otra cédula que la de su cuenta: tampoco', async () => {
      const persona = await quienBusca(e);
      await prueba.prisma.inquilino.update({
        where: { id: persona.id },
        data: { cedula: '52999888' },
      });
      const c = await Conversando.crear(prueba, e, { persona });
      await nuevo(c.anuncio.unidadId, { conversacion_id: c.id }).expect(201);
      expect((await ver(c)).status).toBe(404);
      expect(await c.ver('busca')).toMatchObject({ contrato: null });
    });
  });

  it.each(['nuevo', 'existente'])(
    'si la cuenta se cierra mientras se crea un contrato %s, no queda un contrato en una cuenta cerrada',
    async (cual) => {
      const { unidadId } = await unidadConFicha(e);
      const donde = { id: e.arrendadorId };
      const estado = await mientrasEspera(
        (tx) =>
          tx.$queryRaw`SELECT id FROM "Arrendador" WHERE id = ${e.arrendadorId}::uuid FOR UPDATE`,
        () =>
          (cual === 'nuevo'
            ? nuevo(unidadId)
            : e.existente({ lugar_nuevo: undefined, unidad_id: unidadId })
          ).then((r) => r),
        (tx) =>
          tx.arrendador.update({
            where: donde,
            data: { baja_en: new Date(), sesiones_desde: new Date() },
          }),
      );
      expect(await prueba.prisma.contrato.count()).toBe(0);
      expect(estado).toBe(404);
    },
  );

  it('eliminar la unidad mientras le crean un contrato: responde 409 y la unidad sigue', async () => {
    const { ruta, unidadId } = await unidadConFicha(e);
    // El contrato llega primero a la unidad: quien la elimina ya contó que no había ninguno.
    const estado = await mientrasEspera(
      (tx) =>
        tx.$queryRaw`SELECT id FROM "Unidad" WHERE id = ${unidadId}::uuid FOR UPDATE`,
      () => e.eliminar(ruta).then((r) => r),
      async (tx) => {
        const { id } = await tx.inquilino.create({
          data: { nombre: 'Fermin', cedula: '1234567' },
        });
        await tx.contrato.create({
          data: {
            unidad_id: unidadId,
            arrendador_id: e.arrendadorId,
            inquilino_id: id,
            inquilino_nombre: 'Fermin',
            inquilino_cedula: '1234567',
            inquilino_telefono: '3114567890',
            tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
            canon_centavos: 100,
            dia_pago: 5,
            forma_pago: 'x',
            datos_recaudo: 'x',
            fecha_inicio: new Date(enDias(0)),
            fecha_fin: new Date(enDias(365)),
            estado: 'ACTIVO',
          },
        });
      },
    );
    expect(estado).toBe(409);
    expect(await prueba.prisma.unidad.count({ where: { id: unidadId } })).toBe(
      1,
    );
  });

  it('eliminar la unidad mientras alguien pregunta por su anuncio: 409, y la pregunta queda', async () => {
    const anuncio = await anuncioPublicado(e);
    const persona = await quienBusca(e);
    const estado = await mientrasEspera(
      (tx) =>
        tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncio.id}::uuid FOR UPDATE`,
      () => e.eliminar(anuncio.ruta).then((r) => r),
      (tx) =>
        tx.conversacion.create({
          data: { anuncio_id: anuncio.id, inquilino_id: persona.id },
        }),
    );
    expect(estado).toBe(409);
    expect(await prueba.prisma.conversacion.count()).toBe(1);
  });
});
