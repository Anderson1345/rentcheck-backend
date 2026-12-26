import { Logger } from '@nestjs/common';
import { FrecuenciaBusqueda, Prisma, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../../alerta/crear-alerta';
import { sumarDiasUTC } from '../../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../../common/hoy-bogota.util';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  busquedasActivasSql,
  CONDICIONES_DE_GUARDADA,
  seVeSql,
  TABLAS_DEL_ANUNCIO,
} from '../busqueda-sql';

/** Cuántos avisos de estos recibe una persona, como mucho, en un día de Bogotá. */
export const MAXIMO_AVISOS_AL_DIA = 5;
/** Lo que no alcanzó a salir espera al aviso de una vez al día, hasta por este tiempo. */
const DIAS_QUE_ESPERA = 7;
const PERSONAS_POR_LOTE = 100;
const TIEMPO_MAXIMO_MS = 30_000;

const logger = new Logger('Avísame');

/** Cuáles anuncios se miran: una condición sobre `a`. */
type Cuales = Prisma.Sql;

/**
 * Las parejas de búsqueda y anuncio que faltan por avisar. ÚNICA regla: el anuncio sale al buscar con esos filtros, su
 * novedad es posterior a `desde` y no se avisó ya. Si alguno de los dos bloqueó al otro no se avisa: no se podrían escribir.
 */
const porAvisar = (
  cuales: Cuales,
  personas: Prisma.Sql,
  ahora: Date,
): Prisma.Sql => Prisma.sql`
  b AS MATERIALIZED (${busquedasActivasSql(personas)}),
  parejas AS (
    SELECT b.inquilino_id, b.frecuencia, b.id AS busqueda_id, a.id AS anuncio_id
    FROM ${TABLAS_DEL_ANUNCIO}
    JOIN b ON b.desde < a.novedad_en AND ${CONDICIONES_DE_GUARDADA}
    WHERE ${cuales}
      AND ${seVeSql(ahora)}
      AND NOT EXISTS (
        SELECT 1 FROM "CoincidenciaBusqueda" ya
        WHERE ya.busqueda_id = b.id AND ya.anuncio_id = a.id)
      AND NOT EXISTS (
        SELECT 1 FROM "Bloqueo" bl
        WHERE bl.arrendador_id = a.arrendador_id AND bl.inquilino_id = b.inquilino_id))`;

/** A quiénes hay algo que avisarles, en orden de id. */
async function aQuienes(
  prisma: PrismaService,
  cuales: Cuales,
  frecuencia: Prisma.Sql,
  ahora: Date,
): Promise<string[]> {
  const filas = await prisma.$queryRaw<{ inquilino_id: string }[]>`
    WITH ${porAvisar(cuales, Prisma.sql`true`, ahora)}
    SELECT DISTINCT inquilino_id FROM parejas WHERE ${frecuencia} ORDER BY inquilino_id`;
  return filas.map(({ inquilino_id }) => inquilino_id);
}

/** Sin nombres, lugares ni valores: se lee con la pantalla bloqueada. */
const mensajeDe = (lugares: number): string =>
  lugares === 1
    ? 'Hay un lugar como el que buscas. Ábrelo para verlo.'
    : `Hay ${lugares} lugares como los que buscas. Míralos en tus búsquedas.`;

/**
 * Un solo aviso por persona, con todo lo que le falta por saber de `cuales`. La marca y la alerta van juntas, con la fila de
 * la persona bloqueada: dos corridas a la vez dan un aviso, y el máximo del día se cuenta de verdad. A quien ya llegó al
 * máximo no se le marca nada: le sale mañana, en el aviso de una vez al día.
 */
function avisarLote(
  prisma: PrismaService,
  personas: string[],
  cuales: Cuales,
  ahora: Date,
): Promise<number> {
  return prisma.$transaction(
    async (tx) => {
      const abiertas = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Inquilino"
        WHERE id = ANY(${personas}::uuid[]) AND baja_en IS NULL
        ORDER BY id FOR NO KEY UPDATE`;
      const deHoy = await tx.alerta.groupBy({
        by: ['inquilino_id'],
        where: {
          tipo: TipoAlerta.BUSQUEDA_CON_ANUNCIOS,
          inquilino_id: { in: abiertas.map(({ id }) => id) },
          creado_en: { gte: inicioDelDiaBogota(hoyEnBogota(ahora)) },
        },
        _count: true,
      });
      const llegaron = new Set(
        deHoy
          .filter(({ _count }) => _count >= MAXIMO_AVISOS_AL_DIA)
          .map(({ inquilino_id }) => inquilino_id),
      );
      const reciben = abiertas
        .map(({ id }) => id)
        .filter((id) => !llegaron.has(id));
      if (reciben.length === 0) return 0;
      const nuevos = await tx.$queryRaw<
        { inquilino_id: string; lugares: number; uno: string }[]
      >`
        WITH ${porAvisar(cuales, Prisma.sql`g.inquilino_id = ANY(${reciben}::uuid[])`, ahora)},
        nuevas AS (
          INSERT INTO "CoincidenciaBusqueda" (id, busqueda_id, anuncio_id, creado_en)
          SELECT gen_random_uuid(), busqueda_id, anuncio_id, ${ahora}::timestamptz FROM parejas
          ON CONFLICT (busqueda_id, anuncio_id) DO NOTHING
          RETURNING busqueda_id, anuncio_id)
        SELECT b.inquilino_id,
               count(DISTINCT nuevas.anuncio_id)::int AS lugares,
               min(nuevas.anuncio_id::text) AS uno
        FROM nuevas JOIN b ON b.id = nuevas.busqueda_id
        GROUP BY b.inquilino_id`;
      for (const { inquilino_id, lugares, uno } of nuevos) {
        await crearAlerta(tx, {
          inquilino_id,
          tipo: TipoAlerta.BUSQUEDA_CON_ANUNCIOS,
          anuncio_id: lugares === 1 ? uno : null,
          mensaje: mensajeDe(lugares),
          creado_en: ahora,
        });
      }
      return nuevos.length;
    },
    { timeout: TIEMPO_MAXIMO_MS },
  );
}

/** Por lotes. Si uno falla, sus personas van de a una: la que falle no deja sin aviso a las demás. */
async function avisarA(
  prisma: PrismaService,
  personas: string[],
  cuales: Cuales,
  ahora: Date,
): Promise<number> {
  let avisos = 0;
  for (let i = 0; i < personas.length; i += PERSONAS_POR_LOTE) {
    const lote = personas.slice(i, i + PERSONAS_POR_LOTE);
    try {
      avisos += await avisarLote(prisma, lote, cuales, ahora);
    } catch {
      for (const persona of lote) {
        try {
          avisos += await avisarLote(prisma, [persona], cuales, ahora);
        } catch (error) {
          logger.error(
            `No se pudo avisar a la cuenta ${persona}`,
            error instanceof Error ? error.stack : undefined,
          );
        }
      }
    }
  }
  return avisos;
}

/**
 * Un anuncio se publicó, se activó o bajó de precio: avisa a quien pidió saberlo apenas salga. Si a esa persona le casan
 * varias búsquedas, todas quedan marcadas y el aviso es uno. Devuelve cuántos avisos salieron.
 */
export async function avisarNovedad(
  prisma: PrismaService,
  anuncioId: string,
  ahora: Date = new Date(),
): Promise<number> {
  const este = Prisma.sql`a.id = ${anuncioId}::uuid`;
  const personas = await aQuienes(
    prisma,
    este,
    Prisma.sql`frecuencia = ${FrecuenciaBusqueda.APENAS_SALGA}::"FrecuenciaBusqueda"`,
    ahora,
  );
  return avisarA(prisma, personas, este, ahora);
}

/**
 * Para las tareas diarias: a cada persona, un solo aviso con lo que salió hasta ayer y todavía no sabe. Aquí sale también lo
 * de «apenas salga» que ayer pasó del máximo o que falló. Lo de hoy espera a mañana: así, correrla otra vez no repite.
 * Devuelve cuántos avisos salieron.
 */
export async function avisarBusquedasDiarias(
  prisma: PrismaService,
  ahora: Date = new Date(),
): Promise<number> {
  const hoy = hoyEnBogota(ahora);
  const hastaAyer = Prisma.sql`(
    a.novedad_en < ${inicioDelDiaBogota(hoy)}
    AND a.novedad_en >= ${inicioDelDiaBogota(sumarDiasUTC(hoy, -DIAS_QUE_ESPERA))})`;
  const personas = await aQuienes(prisma, hastaAyer, Prisma.sql`true`, ahora);
  return avisarA(prisma, personas, hastaAyer, ahora);
}
