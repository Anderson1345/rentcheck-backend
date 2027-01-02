import type { Prisma } from '@prisma/client';
import { publicarOpiniones } from '../src/opinion/publicar-opiniones';
import type { PrismaService } from '../src/prisma/prisma.service';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { crearInmueble } from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { Terminado } from './opinion.datos';

/** Lo que encontró la revisión entre agentes de la etapa 6 (BK4 J7). */
describe('Cruces de la etapa 6 (BK4 J7)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  beforeEach(async () => {
    e = await Escenario.crear(prueba.app);
  });
  afterAll(() => prueba.cerrar());

  it('la tarea del día no saca una opinión recién enviada porque la otra se retiró mientras corría', async () => {
    const t = await Terminado.crear(prueba, e);
    await t.opinar('vive').expect(200);
    await t.haceDias('vive', 14);
    const { prisma } = prueba;
    // Justo después de leer cuáles salen hoy.
    const conAlgoEnMedio = {
      opinion: {
        findMany: async (
          consulta: Parameters<typeof prisma.opinion.findMany>[0],
        ) => {
          const filas = await prisma.opinion.findMany(consulta);
          await t.retirar('vive').expect(200);
          await t.opinar('arrienda').expect(200);
          return filas;
        },
      },
      $transaction: (hacer: (tx: Prisma.TransactionClient) => Promise<void>) =>
        prisma.$transaction(hacer),
    } as unknown as PrismaService;
    expect(await publicarOpiniones(conAlgoEnMedio, new Date())).toEqual({
      publicadas: 0,
      errores: 0,
    });
    expect((await t.ver('arrienda')).tuya?.estado).toBe('ESPERANDO');
    expect((await t.ver('vive')).la_de_la_otra_parte).toBeNull();
    expect(await t.avisos('vive')).toEqual([]);
  });

  it('la historia de un lugar no cuenta los gastos: uno anulado parecería vigente', async () => {
    const inmueble = await crearInmueble(prueba.app, e.token, 'CRU-1');
    const unidad = inmueble.unidades[0].id;
    const gasto = idDe(
      await e
        .post('/gastos', {
          inmueble_id: inmueble.id,
          unidad_id: unidad,
          categoria: 'PREDIAL',
          en_que: 'Predial',
          valor_centavos: 50_000_000,
          dia: enDias(0),
        })
        .expect(201),
    );
    await e
      .post(`/gastos/${gasto}/anular`, { motivo: 'Era de otro' })
      .expect(200);
    const { items } = (
      await e
        .get(`/inmuebles/${inmueble.id}/unidades/${unidad}/historia`)
        .expect(200)
    ).body as { items: { tipo: string; texto: string }[] };
    expect(items.filter((i) => i.tipo.startsWith('GASTO'))).toEqual([]);
  });

  it('pedir el expediente no se traba con un pago que se está anotando', async () => {
    const { id } = await e.contrato();
    const { prisma } = prueba;
    let pedido: Promise<{ status: number }> | undefined;
    // Como cualquier pago: primero el contrato y después algo que nombra a quien arrienda.
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Contrato" WHERE id = ${id}::uuid FOR UPDATE`;
        pedido = e
          .get(`/contratos/${id}/expediente/pdf`)
          .then((r) => ({ status: r.status }));
        // Hasta que el expediente esté esperando el contrato.
        for (let i = 0; i < 100; i += 1) {
          const [{ esperan }] = await prisma.$queryRaw<{ esperan: number }[]>`
            SELECT count(*)::int AS esperan FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          if (esperan > 0) break;
          await new Promise((listo) => setTimeout(listo, 30));
        }
        await tx.$queryRaw`SELECT id FROM "Arrendador" WHERE id = ${e.arrendadorId}::uuid FOR KEY SHARE`;
      },
      { timeout: 10_000 },
    );
    expect((await pedido)?.status).toBe(200);
  });
});
