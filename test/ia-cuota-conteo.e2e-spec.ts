import { randomUUID } from 'node:crypto';
import { hoyEnBogota, inicioDelDiaBogota } from '../src/common/hoy-bogota.util';
import { UsoIaService } from '../src/ia/ia-uso.service';
import { PrismaService } from '../src/prisma/prisma.service';

// Qué intentos consumen la cuota diaria (RP10-A), contra la base real de pruebas: solo los que el
// proveedor RESPONDIÓ (OK, o ERROR con tokens = JSON que no validó). Un 429, un 5xx o un tiempo agotado
// (ERROR / TIEMPO sin tokens), la caché y los bloqueos por cuota propia NO cuentan.
describe('Conteo de la cuota de IA (e2e, RP10-A)', () => {
  let prisma: PrismaService;
  let uso: UsoIaService;
  const tarea = `rp10a-conteo-${randomUUID()}`;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    uso = new UsoIaService(prisma);
  });

  afterAll(async () => {
    await prisma.usoIa.deleteMany({ where: { tarea } });
    await prisma.$disconnect();
  });

  const ventana = () => {
    const desde = inicioDelDiaBogota(hoyEnBogota());
    return { desde, hasta: new Date(desde.getTime() + 24 * 60 * 60 * 1000) };
  };

  async function anotar(
    usuarioId: string,
    resultado: 'OK' | 'CACHE' | 'ERROR' | 'CUOTA' | 'TIEMPO',
    tokens?: number,
  ) {
    await uso.registrar({
      usuarioId,
      tarea,
      proveedor: 'groq',
      modelo: 'modelo-prueba',
      resultado,
      duracionMs: 10,
      ...(tokens !== undefined
        ? { tokensEntrada: tokens, tokensSalida: tokens }
        : {}),
    });
  }

  it('cuentan OK y ERROR con tokens (también con 0); no cuentan CACHE, CUOTA, TIEMPO ni ERROR sin tokens', async () => {
    const usuario = randomUUID();
    await anotar(usuario, 'OK', 120);
    await anotar(usuario, 'OK');
    await anotar(usuario, 'ERROR', 80); // respondió con un JSON que no validó
    await anotar(usuario, 'ERROR', 0); // idem, el proveedor no reportó tokens
    // No cuentan:
    await anotar(usuario, 'ERROR'); // 429 / 5xx / rechazada / ilegible
    await anotar(usuario, 'ERROR');
    await anotar(usuario, 'TIEMPO');
    await anotar(usuario, 'CACHE');
    await anotar(usuario, 'CUOTA');
    expect(await uso.contarIntentos({ usuarioId: usuario, ...ventana() })).toBe(
      4,
    );
  });

  it('los 429 del proveedor, por muchos que sean, no gastan la cuota', async () => {
    const usuario = randomUUID();
    for (let i = 0; i < 10; i++) await anotar(usuario, 'ERROR');
    expect(await uso.contarIntentos({ usuarioId: usuario, ...ventana() })).toBe(
      0,
    );
  });

  it('el conteo es por usuario y el global suma a todos con el mismo criterio', async () => {
    const a = randomUUID();
    const b = randomUUID();
    const antes = await uso.contarIntentos(ventana());
    await anotar(a, 'OK', 1);
    await anotar(a, 'ERROR');
    await anotar(b, 'OK', 1);
    await anotar(b, 'OK', 1);
    expect(await uso.contarIntentos({ usuarioId: a, ...ventana() })).toBe(1);
    expect(await uso.contarIntentos({ usuarioId: b, ...ventana() })).toBe(2);
    expect(await uso.contarIntentos(ventana())).toBe(antes + 3);
  });
});
