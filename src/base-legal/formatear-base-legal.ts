import { EntradaBaseLegal } from './base-legal.tipos';

/** Convierte entradas ya seleccionadas en contexto textual para el modelo. */
export function formatearBaseLegalParaModelo(
  entradas: readonly EntradaBaseLegal[],
): string {
  return entradas
    .map(
      (entrada) =>
        `[${entrada.id}] ${entrada.norma}, art. ${entrada.articulo} — ${entrada.titulo}\n${entrada.resumen}\nFuente: ${entrada.fuenteUrl} (verificada ${entrada.fechaVerificacion})`,
    )
    .join('\n\n');
}
