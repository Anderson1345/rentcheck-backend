import {
  etiquetasDistintas,
  mesEnTexto,
  primerNombre,
  unirPartes,
} from './etiquetas';
import type { AccionAsistente, AccionConVariantes } from './herramientas.tipos';

/** Etiqueta del estado de cuenta cuando no se sabe de quién es. */
const CUENTA = 'Ver estado de cuenta';

/** Las posibles etiquetas de la cuenta de un inquilino, de la más corta a la más precisa. */
export function variantesDeCuenta(
  inquilino: string | null,
  unidad: string | null,
  direccion: string | null,
): string[] {
  const nombre = primerNombre(inquilino);
  if (!nombre && !unidad) return [CUENTA];
  const de = (quien: string | null) =>
    quien ? `Cuenta de ${quien}` : 'Cuenta';
  return [
    unirPartes(de(nombre), unidad),
    unirPartes(de(nombre), direccion),
    unirPartes(de(inquilino), unidad),
  ];
}

export function variantesDeMiCuenta(
  unidad: string | null,
  direccion: string | null,
): string[] {
  return [unirPartes('Mi cuenta', unidad), unirPartes('Mi cuenta', direccion)];
}

export function variantesDePago(
  inquilino: string | null,
  unidad: string | null,
  periodo: string | null,
): string[] {
  const nombre = primerNombre(inquilino);
  const quien = nombre ? `Pago de ${nombre}` : 'Revisar pago';
  return [
    unirPartes(quien, mesEnTexto(periodo)),
    unirPartes(quien, unidad),
    unirPartes(quien, mesEnTexto(periodo, true)),
  ];
}

export function variantesDeRecibo(
  periodo: string | null,
  etiqueta: string | null,
): string[] {
  const mes = mesEnTexto(periodo);
  return [
    ...(mes
      ? [`Recibo de ${mes}`, `Recibo de ${mesEnTexto(periodo, true)}`]
      : []),
    etiqueta ? `Recibo ${etiqueta}` : 'Abrir recibo',
  ];
}

const NOMBRE_DOCUMENTO: Record<string, string> = {
  CONTRATO_ORIGINAL: 'Contrato original',
  OTROSI_INCREMENTO: 'Otrosí de incremento',
  OTROSI_PRORROGA: 'Otrosí de prórroga',
};

export function variantesDeDocumento(
  tipo: string | null,
  version: number | null,
): string[] {
  const nombre = NOMBRE_DOCUMENTO[tipo ?? ''] ?? 'Documento del contrato';
  return version === null ? [nombre] : [nombre, `${nombre} v${version}`];
}

/** Un botón a partir de sus variantes; la etiqueta definitiva la pone `conEtiquetasDistintas`. */
export function crearAccion(
  tipo: AccionAsistente['tipo'],
  variantes: string[],
  destino: AccionAsistente['destino'],
): AccionConVariantes {
  return { tipo, etiqueta: variantes[0], variantes, destino };
}

/** Las mismas acciones con una etiqueta única cada una. */
export function conEtiquetasDistintas(
  acciones: readonly AccionConVariantes[],
): AccionConVariantes[] {
  const etiquetas = etiquetasDistintas(
    acciones.map((a) => a.variantes ?? [a.etiqueta]),
  );
  return acciones.map((a, i) => ({ ...a, etiqueta: etiquetas[i] }));
}
