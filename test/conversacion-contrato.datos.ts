import type { PrismaService } from '../src/prisma/prisma.service';

/** Hasta que haya tantas transacciones esperando un bloqueo. */
export async function esperandoBloqueo(
  prisma: PrismaService,
  cuantas: number,
): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (n >= cuantas) return;
    await new Promise((listo) => setTimeout(listo, 20));
  }
  throw new Error(`Nunca hubo ${cuantas} esperando un bloqueo.`);
}

/**
 * Dos peticiones que compiten por una fila, en este orden: se tiene bloqueada hasta que las dos la estén esperando, y al
 * soltarla pasa primero la primera.
 */
export async function enFila<A, B>(
  prisma: PrismaService,
  { tabla, id }: { tabla: 'Unidad' | 'Contrato'; id: string },
  primera: () => PromiseLike<A>,
  segunda: () => PromiseLike<B>,
): Promise<[A, B]> {
  let a!: Promise<A>;
  let b!: Promise<B>;
  await prisma.$transaction(
    async (tx) => {
      await tx.$queryRawUnsafe(
        `SELECT id FROM "${tabla}" WHERE id = $1::uuid FOR UPDATE`,
        id,
      );
      a = Promise.resolve(primera());
      await esperandoBloqueo(prisma, 1);
      b = Promise.resolve(segunda());
      await esperandoBloqueo(prisma, 2);
    },
    { timeout: 15_000 },
  );
  return Promise.all([a, b]);
}
