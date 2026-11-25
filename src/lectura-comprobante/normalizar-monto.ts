function agruparMilesValido(texto: string, separador: string): boolean {
  const grupos = texto.split(separador);
  return (
    grupos.length > 1 &&
    /^[0-9]{1,3}$/.test(grupos[0]) &&
    grupos.slice(1).every((grupo) => /^[0-9]{3}$/.test(grupo))
  );
}

function parsearCantidad(texto: string): number | null {
  const tienePunto = texto.includes('.');
  const tieneComa = texto.includes(',');
  let parteEntera = texto;
  let parteDecimal = '';

  if (tienePunto && tieneComa) {
    const puntoDecimal = texto.lastIndexOf('.') > texto.lastIndexOf(',');
    const decimal = puntoDecimal ? '.' : ',';
    const miles = puntoDecimal ? ',' : '.';
    const partes = texto.split(decimal);
    if (
      partes.length !== 2 ||
      !/^\d{1,2}$/.test(partes[1]) ||
      !agruparMilesValido(partes[0], miles)
    ) {
      return null;
    }
    parteEntera = partes[0].split(miles).join('');
    parteDecimal = partes[1];
  } else if (tienePunto || tieneComa) {
    const separador = tienePunto ? '.' : ',';
    const partes = texto.split(separador);
    if (partes.length === 1) return null;

    if (partes.length > 2) {
      if (!agruparMilesValido(texto, separador)) return null;
      parteEntera = partes.join('');
    } else if (/^\d{3}$/.test(partes[1]) && /^[0-9]{1,3}$/.test(partes[0])) {
      parteEntera = partes.join('');
    } else if (/^\d{1,2}$/.test(partes[1]) && /^\d+$/.test(partes[0])) {
      parteEntera = partes[0];
      parteDecimal = partes[1];
    } else {
      return null;
    }
  }

  if (!/^\d+$/.test(parteEntera)) return null;
  const pesos = Number(parteEntera);
  if (!Number.isSafeInteger(pesos)) return null;

  const centavosDecimal = Number(parteDecimal.padEnd(2, '0') || '0');
  const centavos = pesos * 100 + centavosDecimal;
  return Number.isSafeInteger(centavos) ? centavos : null;
}

/** Convierte un valor monetario en pesos colombianos a centavos enteros. */
export function normalizarMontoCop(texto: string): number | null {
  const coincidencia = texto
    .trim()
    .match(/^(?:COP\s*)?\$?\s*([\d.,]+)\s*(?:COP)?$/i);
  if (!coincidencia) return null;
  return parsearCantidad(coincidencia[1]);
}
