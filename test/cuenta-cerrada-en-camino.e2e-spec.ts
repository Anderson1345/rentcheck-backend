import { pregunta } from './conversacion.datos';
import { esperandoBloqueo } from './conversacion-contrato.datos';
import {
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { contratoValido, vincularContrato } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

type Tx = Parameters<Parameters<AppDePrueba['prisma']['$transaction']>[0]>[0];

/** Una petición que ya pasó la sesión y espera, mientras la cuenta se cierra o el anuncio se elimina (BK3 H9). */
describe('Lo que venía en camino cuando algo se cerró (BK3 H9)', () => {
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

  async function mientrasEspera<T extends { status: number }>(
    bloquear: (tx: Tx) => Promise<unknown>,
    peticion: () => PromiseLike<T>,
    entre: (tx: Tx) => Promise<unknown> = () => Promise.resolve(),
  ): Promise<T> {
    let enCamino!: Promise<T>;
    await prueba.prisma.$transaction(
      async (tx) => {
        await bloquear(tx);
        enCamino = Promise.resolve(peticion());
        await esperandoBloqueo(prueba.prisma, 1);
        await entre(tx);
      },
      { timeout: 15_000 },
    );
    return enCamino;
  }
  const baja = (contrasena: string, token?: string) =>
    e.post('/cuenta/baja', { contrasena, entiendo: true }, token).expect(200);

  const contrato = (unidadId: string) =>
    e.post(
      '/contratos',
      contratoValido(unidadId, '', {
        inquilino_id: undefined,
        inquilino_nuevo: {
          nombre: 'Fermin Zubizarreta',
          cedula: '71234567',
          telefono: '3114567890',
        },
      }),
    );

  it.each([
    ['un contrato', contrato],
    [
      'un arriendo que ya existía',
      (unidadId: string) =>
        e.existente({ lugar_nuevo: undefined, unidad_id: unidadId }),
    ],
  ])('quien arrienda cierra la cuenta: %s no se crea', async (_que, crear) => {
    const { unidadId } = await unidadConFicha(e);
    const r = await mientrasEspera(
      (tx) =>
        tx.$queryRaw`SELECT id FROM "Unidad" WHERE id = ${unidadId}::uuid FOR UPDATE`,
      () => crear(unidadId),
      () => baja('clave123'),
    );
    expect([r.status, await prueba.prisma.contrato.count()]).toEqual([404, 0]);
  });

  it('quien busca cierra la cuenta: el contrato del código no queda en ella', async () => {
    const otro = await e.contrato();
    const seVa = await quienBusca(e);
    const tarde = await mientrasEspera(
      (tx) =>
        tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${seVa.id}::uuid FOR UPDATE`,
      () =>
        vincularContrato(prueba.app, seVa.token, otro.codigo_acceso!.codigo),
      (tx) =>
        tx.inquilino.update({
          where: { id: seVa.id },
          data: { baja_en: new Date() },
        }),
    );
    expect(tarde.status).toBe(404);
    expect(
      await prueba.prisma.contrato.findUniqueOrThrow({
        where: { id: otro.id },
      }),
    ).toMatchObject({ vinculado_en: null, inquilino_id: otro.inquilino.id });
  });

  describe('el perfil y la foto de la cédula no reviven los datos', () => {
    const casos = [
      ['ARRENDADOR', '/arrendadores/perfil'],
      ['INQUILINO', '/inquilino/perfil'],
    ] as const;

    it.each(casos)('%s', async (rol, ruta) => {
      const { prisma, bucket } = prueba;
      const persona: QuienBusca = await quienBusca(e);
      const esArrendador = rol === 'ARRENDADOR';
      const { id, token } = esArrendador
        ? { id: e.arrendadorId, token: e.token }
        : persona;
      const cuenta = () =>
        esArrendador
          ? prisma.arrendador.findUniqueOrThrow({ where: { id } })
          : prisma.inquilino.findUniqueOrThrow({ where: { id } });
      const bloquear = (tx: Tx) =>
        esArrendador
          ? tx.$queryRaw`SELECT id FROM "Arrendador" WHERE id = ${id}::uuid FOR UPDATE`
          : tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${id}::uuid FOR UPDATE`;
      const cerrar = (tx: Tx) => {
        const cambio = {
          where: { id },
          data: { nombre: 'Cuenta cerrada', baja_en: new Date() },
        };
        return esArrendador
          ? tx.arrendador.update(cambio)
          : tx.inquilino.update(cambio);
      };
      const nombre = await mientrasEspera(
        bloquear,
        () => e.patch(ruta, { nombre: 'Rosalba Quintanilla' }, token),
        cerrar,
      );
      expect((await cuenta()).nombre).toBe('Cuenta cerrada');
      expect(nombre.status).toBe(404);

      await (esArrendador
        ? prisma.arrendador.update({ where: { id }, data: { baja_en: null } })
        : prisma.inquilino.update({ where: { id }, data: { baja_en: null } }));
      const archivos = bucket.archivos.size;
      const foto = await mientrasEspera(
        bloquear,
        () =>
          e
            .subir(`${ruta}/foto-cedula`, token)
            .attach('foto', archivoDePrueba('png', 'cedula'), {
              filename: 'cedula.png',
              contentType: 'image/png',
            }),
        cerrar,
      );
      expect(await cuenta()).toMatchObject(
        esArrendador
          ? { foto_cedula_nit_url: null }
          : { foto_cedula_url: null },
      );
      expect(foto.status).toBe(404);
      expect(bucket.archivos.size).toBe(archivos);
    });
  });

  it('la unidad se está eliminando: quien pregunta o reporta recibe que no está', async () => {
    const persona = await quienBusca(e);
    for (const [ruta, cuerpo] of [
      ['preguntar', pregunta()],
      ['reportar', { motivo: 'OTRO', texto: 'No parece de verdad' }],
    ] as const) {
      const anuncio = await anuncioPublicado(e);
      const r = await mientrasEspera(
        (tx) => tx.anuncio.delete({ where: { id: anuncio.id } }),
        () =>
          e.post(
            `/portal/anuncios/${anuncio.codigo}/${ruta}`,
            cuerpo,
            persona.token,
          ),
      );
      expect([ruta, r.status]).toEqual([ruta, 404]);
    }
  });
});
