export function formatearCop(centavos: number): string {
  if (!Number.isFinite(centavos) || !Number.isInteger(centavos)) {
    throw new Error('Los centavos deben ser un entero finito.');
  }
  const pesos = Math.trunc(Math.abs(centavos) / 100);
  const agrupado = String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${centavos < 0 ? '-' : ''}$${agrupado}`;
}
