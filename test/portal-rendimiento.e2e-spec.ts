import { randomUUID } from 'crypto';
import type { FiltrosPortal } from '../src/anuncio/tipos';
import { buscarIds } from '../src/portal/buscar';
import { seVeSql, TABLAS_DEL_ANUNCIO } from '../src/portal/busqueda-sql';
import type { OrdenBusqueda } from '../src/portal/orden';
import { PrismaService } from '../src/prisma/prisma.service';
import { limpiarBd } from './helpers/limpiar-bd';
import { borrarSembrados, sembrarAnuncios } from './portal-busqueda.datos';

const ANUNCIOS = 5_000;
const MAXIMO_MS = 150;

/** Necesita los índices por unidad de `Contrato` y `SolicitudMantenimiento`: sin ellos tarda segundos. */
describe('Buscar entre 5.000 anuncios (BK3 H4)', () => {
  const prisma = new PrismaService();
  const ahora = new Date();

  beforeAll(async () => {
    await prisma.$connect();
    await limpiarBd(prisma);
    const { id: arrendadorId } = await prisma.arrendador.create({
      data: {
        nombre: 'Rosalba Quintanilla',
        correo: `rendimiento-${randomUUID()}@correo.com`,
        telefono: '3001112233',
        contrasena_hash: 'x',
      },
    });
    for (let semilla = 1; semilla <= ANUNCIOS / 1_000; semilla += 1) {
      await sembrarAnuncios(prisma, {
        cantidad: 1_000,
        arrendadorId,
        ahora,
        rareza: 0,
        semilla,
        lugar: (azar) =>
          azar.pasa(0.7)
            ? [
                'Bogotá',
                azar.uno(['Suba', 'Usaquén', 'Kennedy', 'Chapinero']),
                `Barrio Número ${azar.entero(1, 300)}`,
              ]
            : ['Tunja', null, `Barrio ${azar.entero(1, 60)}`],
      });
    }
    // Como en la vida real: casi ninguna foto tiene permiso expreso, y hay que comparar su fecha con los contratos.
    await prisma.$executeRaw`ANALYZE`;
    await prisma.fotoUnidad.updateMany({ data: { mostrar_habitada_en: null } });
    const seVen = await prisma.$queryRaw<{ unidad_id: string }[]>`
      SELECT a.unidad_id FROM ${TABLAS_DEL_ANUNCIO} WHERE ${seVeSql(ahora)}`;
    await prisma.fotoUnidad.updateMany({
      where: { unidad_id: { notIn: seVen.map(({ unidad_id }) => unidad_id) } },
      data: { mostrar_habitada_en: ahora },
    });
    await prisma.$executeRaw`ANALYZE`;
  }, 120_000);
  afterAll(async () => {
    await borrarSembrados(prisma);
    await prisma.$disconnect();
  }, 60_000);

  it.each<[string, OrdenBusqueda, FiltrosPortal]>([
    ['todos, los más nuevos', 'NUEVOS', {}],
    ['todos, por precio', 'PRECIO', {}],
    [
      'una ciudad, dos zonas y un máximo',
      'PRECIO',
      {
        ciudad: 'bogota',
        zonas: ['suba', 'barrio numero 7'],
        maximo_centavos: 200_000_000,
      },
    ],
    ['con historia, por tamaño', 'TAMANO', { con_historia: true }],
    [
      'todos los filtros',
      'PRECIO',
      {
        tipo: 'APARTAMENTO',
        ciudad: 'bogota',
        zonas: ['suba', 'chapinero'],
        maximo_centavos: 300_000_000,
        mascotas: true,
        amoblado: false,
        parqueadero: true,
        sin_codeudor: true,
        con_historia: true,
        habitaciones_minimas: 2,
      },
    ],
  ])('%s: en menos de 150 ms', async (_, orden, filtros) => {
    const tiempos: number[] = [];
    let cantidad = 0;
    for (let i = 0; i < 5; i += 1) {
      const antes = performance.now();
      ({ cantidad } = await buscarIds(
        prisma,
        { filtros, orden, limite: 20 },
        ahora,
      ));
      tiempos.push(performance.now() - antes);
    }
    expect(cantidad).toBeGreaterThan(0);
    if (Object.keys(filtros).length === 0) expect(cantidad).toBe(ANUNCIOS);
    // La más rápida de cinco: mide la consulta, no lo ocupada que esté la máquina.
    expect(Math.min(...tiempos)).toBeLessThan(MAXIMO_MS);
  });
});
