import { FILTRO_INTENTOS_QUE_CUENTAN, UsoIaService } from './ia-uso.service';
import type { PrismaService } from '../prisma/prisma.service';

function crear() {
  const count = jest.fn().mockResolvedValue(7);
  const prisma = { usoIa: { count } } as unknown as PrismaService;
  return { servicio: new UsoIaService(prisma), count };
}

describe('UsoIaService.contarIntentos (qué consume la cuota)', () => {
  const desde = new Date('2030-03-15T05:00:00Z');
  const hasta = new Date('2030-03-16T05:00:00Z');

  it('cuenta solo lo que el proveedor respondió: OK, o ERROR con tokens', async () => {
    const { servicio, count } = crear();
    await expect(servicio.contarIntentos({ desde, hasta })).resolves.toBe(7);
    expect(count).toHaveBeenCalledWith({
      where: {
        OR: [
          { resultado: 'OK' },
          { resultado: 'ERROR', tokens_entrada: { not: null } },
        ],
        creado_en: { gte: desde, lt: hasta },
      },
    });
  });

  it('con usuario, filtra además por usuario_id', async () => {
    const { servicio, count } = crear();
    await servicio.contarIntentos({ usuarioId: 'u1', desde, hasta });
    const [argumento] = count.mock.calls[0] as [
      { where: Record<string, unknown> },
    ];
    expect(argumento.where.usuario_id).toBe('u1');
    expect(argumento.where.creado_en).toEqual({ gte: desde, lt: hasta });
  });

  it('nunca cuenta CACHE, CUOTA ni TIEMPO, ni un ERROR sin tokens (429, 5xx, rechazada, ilegible)', () => {
    const resultados = FILTRO_INTENTOS_QUE_CUENTAN.map((c) => c.resultado);
    expect(resultados).toEqual(['OK', 'ERROR']);
    expect(resultados).not.toContain('CACHE');
    expect(resultados).not.toContain('CUOTA');
    expect(resultados).not.toContain('TIEMPO');
    // El ERROR solo cuenta con tokens: sin esa condición un 429 consumiría la cuota.
    const error = FILTRO_INTENTOS_QUE_CUENTAN[1] as {
      tokens_entrada?: { not: null };
    };
    expect(error.tokens_entrada).toEqual({ not: null });
  });
});
