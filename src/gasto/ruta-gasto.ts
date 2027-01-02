/** Bajo el que van todos los archivos de sus gastos: la baja y las correcciones solo borran lo que empiece así. */
export const prefijoDeGastos = (arrendadorId: string): string =>
  `arrendadores/${arrendadorId}/gastos/`;
