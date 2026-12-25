/** Cuántos elementos se listan de cada pendiente (la cantidad es siempre la de verdad). */
export const MAX_PENDIENTES = 5;

export interface Pendientes<T> {
  cantidad: number;
  elementos: T[];
}

/** `filas` ya viene en orden, primero lo más viejo. */
export function resumirPendientes<F, T>(
  filas: F[],
  mostrar: (fila: F) => T,
): Pendientes<T> {
  return {
    cantidad: filas.length,
    elementos: filas.slice(0, MAX_PENDIENTES).map(mostrar),
  };
}
