import { LimpiezaTecnicaService } from '../src/alerta/limpieza-tecnica.service';
import { esperandoBloqueo } from './conversacion-contrato.datos';
import {
  anuncioPublicado,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { contratoValido } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

type Tx = Parameters<Parameters<AppDePrueba['prisma']['$transaction']>[0]>[0];

/** Lo que salió de revisar entre los dos (BK3 H9): cada cruce, exacto y sin depender de la suerte. */
describe('Dos cosas a la vez en el portal (BK3 H9)', () => {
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

  /** La petición queda esperando lo que `bloquear` tomó; mientras tanto pasa `entre`, y después sigue. */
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
  const laUnidad = (id: string) => (tx: Tx) =>
    tx.$queryRaw`SELECT id FROM "Unidad" WHERE id = ${id}::uuid FOR UPDATE`;
  const cerrarLaCuenta = () =>
    e.post('/cuenta/baja', { contrasena: 'clave123', entiendo: true });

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

  describe('quien arrienda cierra la cuenta', () => {
    it('una foto de la ficha que venía en camino no queda guardada', async () => {
      const { unidadId, ruta } = await unidadConFicha(e);
      const antes = prueba.bucket.archivos.size;
      const r = await mientrasEspera(
        laUnidad(unidadId),
        () =>
          e
            .subir(`${ruta}/fotos`)
            .field('espacio', 'Cocina')
            .attach('foto', archivoDePrueba('png', 'otra'), {
              filename: 'cocina.png',
              contentType: 'image/png',
            }),
        () => cerrarLaCuenta().expect(200),
      );
      expect(r.status).toBe(404);
      expect(
        await prueba.prisma.fotoUnidad.count({ where: { retirada_en: null } }),
      ).toBe(0);
      expect(prueba.bucket.archivos.size).toBeLessThan(antes);
    });
  });

  describe('eliminar la unidad', () => {
    it('si alguien está preguntando, espera y dice que no se puede', async () => {
      const anuncio = await anuncioPublicado(e);
      const persona = await quienBusca(e);
      // Una pregunta a medio guardar: el mismo bloqueo y la misma fila.
      const r = await mientrasEspera(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncio.id}::uuid FOR UPDATE`;
          await tx.conversacion.create({
            data: { anuncio_id: anuncio.id, inquilino_id: persona.id },
          });
        },
        () => e.eliminar(anuncio.ruta),
      );
      expect([r.status, (r.body as { codigo: string }).codigo]).toEqual([
        409,
        'UNIDAD_CON_CONVERSACIONES',
      ]);
    });

    it('si se le está haciendo un contrato, espera y dice que no se puede', async () => {
      const { unidadId, ruta } = await unidadConFicha(e);
      let creado!: Promise<{ status: number }>;
      const r = await mientrasEspera(
        laUnidad(unidadId),
        async () => {
          creado = Promise.resolve(contrato(unidadId));
          await esperandoBloqueo(prueba.prisma, 1);
          return e.eliminar(ruta);
        },
        () => esperandoBloqueo(prueba.prisma, 2),
      );
      expect((await creado).status).toBe(201);
      expect(r.status).toBe(409);
    });
  });

  it('reportar mientras la limpieza borra esa conversación: el reporte queda, sin ella', async () => {
    const anuncio = await anuncioPublicado(e);
    const persona = await quienBusca(e);
    const { id } = await prueba.prisma.conversacion.create({
      data: {
        anuncio_id: anuncio.id,
        inquilino_id: persona.id,
        estado: 'CERRADA',
        cerrada_en: new Date(0),
      },
    });
    const limpieza = prueba.app.get<LimpiezaTecnicaService>(
      LimpiezaTecnicaService,
      { strict: false },
    );
    const { prisma } = prueba;
    // La limpieza se detiene justo antes de confirmar, con la conversación ya borrada.
    let reporte!: Promise<{ status: number }>;
    const original = prisma.$transaction.bind(prisma) as (
      hacer: (tx: Tx) => Promise<unknown>,
      opciones?: object,
    ) => Promise<unknown>;
    let primera = true;
    const espia = jest
      .spyOn(prisma, '$transaction')
      .mockImplementation(
        (hacer: (tx: Tx) => Promise<unknown>, opciones?: object) => {
          if (!primera) return original(hacer, opciones);
          primera = false;
          return original(async (tx) => {
            const hecho = await hacer(tx);
            reporte = Promise.resolve(
              e.post(
                `/portal/anuncios/${anuncio.codigo}/reportar`,
                { motivo: 'OTRO', texto: 'No parece de verdad' },
                persona.token,
              ),
            );
            await esperandoBloqueo(prisma, 1);
            return hecho;
          }, opciones);
        },
      );
    try {
      expect(await limpieza.limpiar()).toMatchObject({
        conversaciones: 1,
        errores: 0,
      });
      expect((await reporte).status).toBe(201);
    } finally {
      espia.mockRestore();
    }
    expect(await prisma.conversacion.count({ where: { id } })).toBe(0);
    expect(await prisma.reporteAnuncio.findFirst()).toMatchObject({
      conversacion_id: null,
    });
  });
});
