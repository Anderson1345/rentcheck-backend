const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCIA =
  /^RC-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-([1-9][0-9]{0,2})$/;

export function construirReferenciaPago(
  pagoId: string,
  intento: number,
): string {
  if (typeof pagoId !== 'string' || !UUID.test(pagoId)) {
    throw new Error('El ID del pago debe ser un UUID válido.');
  }
  if (!Number.isInteger(intento) || intento < 1 || intento > 999) {
    throw new Error('El intento debe ser un entero entre 1 y 999.');
  }

  return `RC-${pagoId.toLowerCase()}-${intento}`;
}

export function leerReferenciaPago(
  referencia: string,
): { pagoId: string; intento: number } | null {
  try {
    if (typeof referencia !== 'string') {
      return null;
    }
    const coincidencia = REFERENCIA.exec(referencia);
    if (coincidencia === null) {
      return null;
    }
    const intento = Number(coincidencia[2]);
    if (intento < 1 || intento > 999) {
      return null;
    }
    return { pagoId: coincidencia[1], intento };
  } catch {
    return null;
  }
}
