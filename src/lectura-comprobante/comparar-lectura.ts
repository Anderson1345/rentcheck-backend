import {
  DatosComparacionComprobante,
  EstadoCoincidencia,
  LecturaComprobante,
  ResultadoComparacionLectura,
} from './tipos';

function fechaBogota(valor: string | Date | null): string | null {
  if (valor === null) return null;
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    return valor;
  }
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(fecha);
  const obtener = (tipo: string) =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${obtener('year')}-${obtener('month')}-${obtener('day')}`;
}

function compararConFuentes<T>(
  leido: T | null,
  valores: Array<T | null>,
  iguales: (a: T, b: T) => boolean,
): EstadoCoincidencia {
  if (leido === null) return 'SIN_DATO';
  const disponibles = valores.filter((valor): valor is T => valor !== null);
  if (disponibles.length === 0) return 'SIN_DATO';
  return disponibles.every((valor) => iguales(leido, valor))
    ? 'IGUAL'
    : 'DIFIERE';
}

function normalizarReferencia(valor: string): string {
  return valor.replace(/\s+/g, '').toLocaleLowerCase('es-CO');
}

export function compararLectura(
  lectura: LecturaComprobante,
  reportado: DatosComparacionComprobante,
  esperado: DatosComparacionComprobante,
): ResultadoComparacionLectura {
  const monto = compararConFuentes(
    lectura.monto_centavos,
    [reportado.monto_centavos, esperado.monto_centavos],
    (a, b) => a === b,
  );
  const fechaLeida = fechaBogota(lectura.fecha);
  const fecha = compararConFuentes(
    fechaLeida,
    [fechaBogota(reportado.fecha), fechaBogota(esperado.fecha)],
    (a, b) => a === b,
  );

  const referenciaEsperada = esperado.referencia;
  let referencia: EstadoCoincidencia;
  if (referenciaEsperada === null) {
    referencia = 'SIN_DATO';
  } else if (lectura.referencia === null) {
    referencia = 'SIN_DATO';
  } else {
    referencia = normalizarReferencia(lectura.referencia).includes(
      normalizarReferencia(referenciaEsperada),
    )
      ? 'IGUAL'
      : 'DIFIERE';
  }

  let semaforo: ResultadoComparacionLectura['semaforo'];
  if (monto === 'DIFIERE' || referencia === 'DIFIERE') {
    semaforo = 'ROJO';
  } else if (
    monto === 'SIN_DATO' ||
    fecha === 'SIN_DATO' ||
    (referencia === 'SIN_DATO' && referenciaEsperada !== null) ||
    fecha === 'DIFIERE'
  ) {
    semaforo = 'AMARILLO';
  } else {
    semaforo = 'VERDE';
  }

  return { monto, fecha, referencia, semaforo };
}
