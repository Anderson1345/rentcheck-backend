import { createHash, timingSafeEqual } from 'node:crypto';

export interface EventoWompi {
  data: Record<string, unknown>;
  signature: {
    properties: string[];
    checksum: string;
  };
  timestamp: number;
}

export interface DatosFirmaIntegridad {
  referencia: string;
  montoCentavos: number;
  moneda: string;
  secretoIntegridad: string;
}

export interface DatosVerificarChecksumEvento {
  evento: unknown;
  checksumEncabezado?: string;
  secretoEventos: string;
}

function sha256Hex(cadena: string): string {
  return createHash('sha256').update(cadena, 'utf8').digest('hex');
}

export function calcularFirmaIntegridad({
  referencia,
  montoCentavos,
  moneda,
  secretoIntegridad,
}: DatosFirmaIntegridad): string {
  if (typeof referencia !== 'string' || referencia.trim().length === 0) {
    throw new Error('La referencia no puede estar vacía.');
  }
  if (!Number.isSafeInteger(montoCentavos) || montoCentavos <= 0) {
    throw new Error('El monto en centavos debe ser un entero seguro positivo.');
  }
  if (moneda !== 'COP') {
    throw new Error('La moneda debe ser COP.');
  }
  if (
    typeof secretoIntegridad !== 'string' ||
    secretoIntegridad.trim().length === 0
  ) {
    throw new Error('El secreto de integridad no puede estar vacío.');
  }

  return sha256Hex(
    `${referencia}${montoCentavos}${moneda}${secretoIntegridad}`,
  );
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

export function construirCadenaEvento(
  evento: EventoWompi,
  secretoEventos: string,
): string {
  if (!esObjeto(evento) || !esObjeto(evento.data)) {
    throw new Error('El evento o sus datos no tienen un formato válido.');
  }
  if (!esObjeto(evento.signature)) {
    throw new Error('La firma del evento no tiene un formato válido.');
  }
  const propiedades: unknown = evento.signature.properties;
  if (
    !Array.isArray(propiedades) ||
    propiedades.length === 0 ||
    !propiedades.every((propiedad) => typeof propiedad === 'string')
  ) {
    throw new Error(
      'Las propiedades de la firma deben ser una lista de rutas.',
    );
  }
  if (typeof evento.signature.checksum !== 'string') {
    throw new Error('El checksum del evento no tiene un formato válido.');
  }
  if (
    typeof evento.timestamp !== 'number' ||
    !Number.isInteger(evento.timestamp)
  ) {
    throw new Error('La marca de tiempo debe ser un entero.');
  }
  if (typeof secretoEventos !== 'string' || secretoEventos.length === 0) {
    throw new Error('El secreto de eventos no puede estar vacío.');
  }

  const valores = propiedades.map((ruta) => {
    const segmentos = ruta.split('.');
    if (segmentos.some((segmento) => segmento.length === 0)) {
      throw new Error('Una ruta de la firma no es válida.');
    }

    let actual: unknown = evento.data;
    for (const segmento of segmentos) {
      if (
        (typeof actual !== 'object' || actual === null) &&
        typeof actual !== 'function'
      ) {
        throw new Error('No existe una ruta indicada en la firma.');
      }
      if (!Object.prototype.hasOwnProperty.call(actual, segmento)) {
        throw new Error('No existe una ruta indicada en la firma.');
      }
      actual = (actual as Record<string, unknown>)[segmento];
    }

    if (
      typeof actual !== 'string' &&
      typeof actual !== 'number' &&
      typeof actual !== 'boolean'
    ) {
      throw new Error(
        'Una propiedad firmada no tiene un valor primitivo válido.',
      );
    }
    return String(actual);
  });

  return `${valores.join('')}${evento.timestamp}${secretoEventos}`;
}

function compararConstanteSinMayusculas(a: string, b: string): boolean {
  const bufferA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufferB = Buffer.from(b.toLowerCase(), 'utf8');
  if (bufferA.length !== bufferB.length) {
    return false;
  }
  return timingSafeEqual(bufferA, bufferB);
}

function esEventoWompi(valor: unknown): valor is EventoWompi {
  if (!esObjeto(valor) || !esObjeto(valor.signature)) {
    return false;
  }
  return (
    Array.isArray(valor.signature.properties) &&
    valor.signature.properties.length > 0 &&
    valor.signature.properties.every(
      (propiedad) => typeof propiedad === 'string',
    ) &&
    typeof valor.signature.checksum === 'string' &&
    typeof valor.timestamp === 'number' &&
    Number.isInteger(valor.timestamp) &&
    esObjeto(valor.data)
  );
}

export function verificarChecksumEvento({
  evento,
  checksumEncabezado,
  secretoEventos,
}: DatosVerificarChecksumEvento): boolean {
  try {
    if (!esEventoWompi(evento)) {
      return false;
    }
    if (
      checksumEncabezado !== undefined &&
      typeof checksumEncabezado !== 'string'
    ) {
      return false;
    }

    const calculado = sha256Hex(construirCadenaEvento(evento, secretoEventos));
    if (!compararConstanteSinMayusculas(calculado, evento.signature.checksum)) {
      return false;
    }
    return checksumEncabezado === undefined
      ? true
      : compararConstanteSinMayusculas(calculado, checksumEncabezado);
  } catch {
    return false;
  }
}
