import { ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

const INTENTOS = 12;
/** Menos de lo que PostgreSQL espera (1 s) antes de cancelar a uno de dos que se traban. */
const ESPERA_MS = 300;
/** Esperó demasiado una fila, o se trabó con otra transacción. */
const OCUPADA = /55P03|40P01|lock timeout|deadlock/i;

function estaOcupada(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, meta } = error as { code?: string; meta?: unknown };
  return (
    code === 'P2034' ||
    OCUPADA.test(error.message) ||
    OCUPADA.test(JSON.stringify(meta ?? null))
  );
}

/**
 * Una transacción que bloquea una cuenta para cerrarla. Casi todo lo demás bloquea primero lo suyo y luego nombra la cuenta:
 * si se cruzan, es esta la que suelta todo y vuelve a empezar, y a la otra persona nunca le falla nada. Mientras corre no se
 * puede haber hecho nada por fuera de la transacción.
 */
export async function cederElPaso<T>(
  prisma: PrismaService,
  hacer: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let intento = 1; intento <= INTENTOS; intento += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${ESPERA_MS}ms'`);
        return hacer(tx);
      });
    } catch (error) {
      if (!estaOcupada(error)) throw error;
      await new Promise((seguir) =>
        setTimeout(seguir, 20 + Math.random() * 80),
      );
    }
  }
  throw cuentaOcupada();
}

export const cuentaOcupada = () =>
  new ServiceUnavailableException({
    codigo: 'CUENTA_OCUPADA',
    mensaje:
      'No pudimos cerrar la cuenta porque algo tuyo se estaba guardando. Tu cuenta sigue abierta; intenta de nuevo en un momento.',
  });
