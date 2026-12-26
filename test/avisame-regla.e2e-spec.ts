import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import type { FiltrosPortal } from '../src/anuncio/tipos';
import {
  avisarBusquedasDiarias,
  avisarNovedad,
} from '../src/portal/avisame/avisar';
import { BusquedasService } from '../src/portal/avisame/busquedas.service';
import { buscarIds } from '../src/portal/buscar';
import { PrismaService } from '../src/prisma/prisma.service';
import { limpiarBd } from './helpers/limpiar-bd';
import {
  azarDe,
  borrarSembrados,
  LUGARES,
  sembrarAnuncios,
} from './portal-busqueda.datos';

const DIA = 24 * 60 * 60 * 1000;
type Azar = ReturnType<typeof azarDe>;
type Guardada = Prisma.BusquedaGuardadaCreateManyInput & { id: string };

/** Una búsqueda cualquiera. Cada filtro que se pide deja menos anuncios: con `pocos`, casan más. */
function filtrosAlAzar(azar: Azar, pocos: number) {
  const o = <T>(valor: T) => (azar.pasa(pocos) ? null : valor);
  const lugar = azar.uno(LUGARES.slice(0, 10));
  return {
    tipo: o(azar.uno(['APARTAMENTO', 'CASA', 'HABITACION'] as const)),
    ciudad: o(lugar[0]),
    zonas: azar.pasa(0.3) ? [lugar[2] ?? 'Suba', 'cedritos'] : [],
    maximo_centavos: o(azar.entero(50, 400) * 1_000_000),
    mascotas: o(azar.pasa(0.5)),
    amoblado: o(azar.pasa(0.5)),
    parqueadero: o(azar.pasa(0.5)),
    sin_codeudor: o(azar.pasa(0.5)),
    ascensor: o(azar.pasa(0.5)),
    con_historia: o(azar.pasa(0.5)),
    habitaciones_minimas: o(azar.entero(1, 3)),
  } satisfies FiltrosPortal;
}

describe('«Avísame» usa la misma regla de buscar (BK3 H6)', () => {
  const prisma = new PrismaService();
  const ahora = new Date();
  const mañana = new Date(ahora.getTime() + DIA);
  const antes = new Date(ahora.getTime() - DIA);
  let arrendadorId: string;

  const personas = async (cantidad: number) => {
    const ids = Array.from({ length: cantidad }, () => randomUUID());
    await prisma.inquilino.createMany({
      data: ids.map((id) => ({ id, nombre: 'Hermenegildo Tibaduiza' })),
    });
    return ids;
  };
  const guardadas = (
    filtros: ReturnType<typeof filtrosAlAzar>[],
    deQuien: (i: number) => string,
    frecuencia: (i: number) => 'APENAS_SALGA' | 'UNA_VEZ_AL_DIA',
  ): Guardada[] =>
    filtros.map((f, i) => ({
      id: randomUUID(),
      inquilino_id: deQuien(i),
      ...f,
      maximo_centavos:
        f.maximo_centavos === null ? null : BigInt(f.maximo_centavos),
      frecuencia: frecuencia(i),
      desde: antes,
    }));

  beforeAll(async () => {
    await prisma.$connect();
    await limpiarBd(prisma);
    ({ id: arrendadorId } = await prisma.arrendador.create({
      data: {
        nombre: 'Rosalba Quintanilla',
        correo: `avisame-${randomUUID()}@correo.com`,
        telefono: '3001112233',
        contrasena_hash: 'x',
      },
    }));
  }, 60_000);
  afterAll(async () => {
    await prisma.coincidenciaBusqueda.deleteMany();
    await prisma.busquedaGuardada.deleteMany();
    await prisma.alerta.deleteMany();
    await borrarSembrados(prisma);
    await prisma.$disconnect();
  }, 60_000);

  it('lo que se avisa es exactamente lo que sale al buscar con esos filtros', async () => {
    await sembrarAnuncios(prisma, {
      cantidad: 400,
      arrendadorId,
      ahora,
      rareza: 0.25,
      semilla: 21,
    });
    const azar = azarDe(5);
    const filtros = Array.from({ length: 200 }, (_, i) =>
      filtrosAlAzar(azar, i % 2 === 0 ? 0.9 : 0.7),
    );
    const gente = await personas(filtros.length);
    const suyas = guardadas(
      filtros,
      (i) => gente[i],
      () => 'UNA_VEZ_AL_DIA',
    );
    await prisma.busquedaGuardada.createMany({ data: suyas });
    await avisarBusquedasDiarias(prisma, mañana);

    const avisados = new Map<string, string[]>();
    for (const c of await prisma.coincidenciaBusqueda.findMany()) {
      avisados.set(c.busqueda_id, [
        ...(avisados.get(c.busqueda_id) ?? []),
        c.anuncio_id,
      ]);
    }
    let conAlgo = 0;
    for (const [i, { id }] of suyas.entries()) {
      const { ids } = await buscarIds(
        prisma,
        { filtros: filtros[i], orden: 'NUEVOS', limite: 1_000 },
        mañana,
      );
      if (ids.length > 0) conAlgo += 1;
      expect([filtros[i], (avisados.get(id) ?? []).sort()]).toEqual([
        filtros[i],
        ids.sort(),
      ]);
    }
    expect(conAlgo).toBeGreaterThan(60);
    expect(conAlgo).toBeLessThan(200);

    // Y cada persona recibió un aviso si salió algo, y ninguno si no.
    expect(await prisma.alerta.count()).toBe(conAlgo);
  }, 60_000);

  it('con 2.000 búsquedas guardadas: un anuncio nuevo, la demanda y el aviso diario, rápido', async () => {
    const azar = azarDe(8);
    const gente = await personas(600);
    await prisma.busquedaGuardada.createMany({
      data: guardadas(
        Array.from({ length: 1_800 }, () => filtrosAlAzar(azar, 0.8)),
        (i) => gente[i % gente.length],
        (i) => (i % 2 === 0 ? 'APENAS_SALGA' : 'UNA_VEZ_AL_DIA'),
      ),
    });
    await prisma.$executeRaw`ANALYZE`;
    expect(await prisma.busquedaGuardada.count()).toBe(2_000);
    const medir = async <T>(hacer: () => Promise<T>) => {
      const inicio = performance.now();
      const valor = await hacer();
      return { valor, ms: Math.round(performance.now() - inicio) };
    };
    const visibles = await buscarIds(
      prisma,
      { filtros: {}, orden: 'NUEVOS', limite: 20 },
      ahora,
    );

    const servicio = new BusquedasService(prisma);
    const demandas: number[] = [];
    for (const id of visibles.ids.slice(0, 5)) {
      const { ms } = await medir(() => servicio.demanda(id, arrendadorId));
      demandas.push(ms);
    }
    await prisma.alerta.deleteMany();
    const primera = await medir(() =>
      avisarNovedad(prisma, visibles.ids[0], ahora),
    );
    const repetida = await medir(() =>
      avisarNovedad(prisma, visibles.ids[0], ahora),
    );
    const diario = await medir(() => avisarBusquedasDiarias(prisma, mañana));
    const otraVez = await medir(() => avisarBusquedasDiarias(prisma, mañana));
    console.log(
      `2.000 búsquedas, ${visibles.cantidad} anuncios: demanda ${demandas.join(', ')} ms; anuncio nuevo ${primera.ms} ms (${primera.valor} avisos), sin nada que avisar ${repetida.ms} ms; diario ${diario.ms} ms (${diario.valor} avisos), otra vez ${otraVez.ms} ms`,
    );
    expect(primera.valor).toBeGreaterThan(20);
    expect(repetida.valor).toBe(0);
    expect(diario.valor).toBeGreaterThan(300);
    expect(otraVez.valor).toBe(0);
    expect(Math.min(...demandas)).toBeLessThan(200);
    expect(repetida.ms).toBeLessThan(300);
    expect(primera.ms).toBeLessThan(2_000);
    expect(diario.ms).toBeLessThan(15_000);
  }, 60_000);
});
