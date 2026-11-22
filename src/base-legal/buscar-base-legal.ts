import { ENTRADAS_BASE_LEGAL } from './base-legal.datos';
import { EntradaBaseLegal, RolBaseLegal } from './base-legal.tipos';

export interface OpcionesBuscarBaseLegal {
  rol: RolBaseLegal;
  limite?: number;
  entradas?: readonly EntradaBaseLegal[];
}

const CONECTORES = new Set([
  'de',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'que',
  'por',
  'para',
  'con',
  'del',
  'al',
  'en',
  'y',
  'o',
  'se',
  'su',
  'mi',
]);

function palabrasNormalizadas(texto: string): string[] {
  return texto
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((palabra) => palabra.length > 2 && !CONECTORES.has(palabra));
}

function puntuar(
  consulta: readonly string[],
  entrada: EntradaBaseLegal,
): number {
  const etiquetas = new Set(entrada.etiquetas.flatMap(palabrasNormalizadas));
  const titulo = new Set(palabrasNormalizadas(entrada.titulo));
  const resumen = new Set(palabrasNormalizadas(entrada.resumen));

  let puntaje = 0;
  for (const palabra of consulta) {
    if (etiquetas.has(palabra)) puntaje += 3;
    if (titulo.has(palabra)) puntaje += 2;
    if (resumen.has(palabra)) puntaje += 1;
  }
  return puntaje;
}

/** Busca coincidencias deterministas por palabra exacta, rol y estado. */
export function buscarBaseLegal(
  consulta: string,
  opciones: OpcionesBuscarBaseLegal,
): EntradaBaseLegal[] {
  const palabrasConsulta = [...new Set(palabrasNormalizadas(consulta))];
  if (palabrasConsulta.length === 0) {
    return [];
  }

  const limiteSolicitado = opciones.limite ?? 3;
  const limite = Math.max(0, Math.min(10, Math.floor(limiteSolicitado)));
  if (limite === 0) {
    return [];
  }

  return (opciones.entradas ?? ENTRADAS_BASE_LEGAL)
    .filter(
      (entrada) =>
        entrada.estado === 'VERIFICADA' &&
        entrada.visiblePara.includes(opciones.rol),
    )
    .map((entrada) => ({
      entrada,
      puntaje: puntuar(palabrasConsulta, entrada),
    }))
    .filter((coincidencia) => coincidencia.puntaje > 0)
    .sort(
      (a, b) =>
        b.puntaje - a.puntaje ||
        (a.entrada.id < b.entrada.id
          ? -1
          : a.entrada.id > b.entrada.id
            ? 1
            : 0),
    )
    .slice(0, limite)
    .map((coincidencia) => coincidencia.entrada);
}
