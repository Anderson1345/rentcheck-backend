import { normalizarMontoCop } from './normalizar-monto';
import { LecturaComprobante, MEDIOS_COMPROBANTE } from './tipos';

export type ResultadoValidacionLectura =
  { ok: true; lectura: LecturaComprobante } | { ok: false; errores: string[] };

function esRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function hoyEnBogota(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const obtener = (tipo: string) =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${obtener('year')}-${obtener('month')}-${obtener('day')}`;
}

function esFechaIsoReal(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const valor = new Date(0);
  valor.setUTCHours(0, 0, 0, 0);
  valor.setUTCFullYear(anio, mes - 1, dia);
  return (
    valor.getUTCFullYear() === anio &&
    valor.getUTCMonth() === mes - 1 &&
    valor.getUTCDate() === dia
  );
}

function valorNuloOIndefinido(valor: unknown): boolean {
  return valor === null || valor === undefined;
}

export function validarLectura(entrada: unknown): ResultadoValidacionLectura {
  if (!esRegistro(entrada)) {
    return { ok: false, errores: ['La lectura debe ser un objeto.'] };
  }

  const errores: string[] = [];
  const crudoMonto = entrada.monto_centavos;
  let montoCentavos: number | null = null;
  if (!valorNuloOIndefinido(crudoMonto)) {
    if (typeof crudoMonto === 'number' && Number.isSafeInteger(crudoMonto)) {
      montoCentavos = crudoMonto;
    } else if (typeof crudoMonto === 'string') {
      montoCentavos = normalizarMontoCop(crudoMonto);
    }
    if (montoCentavos === null) {
      errores.push('El monto no tiene un formato válido.');
    } else if (montoCentavos <= 0 || montoCentavos > 10_000_000_000) {
      errores.push(
        'El monto debe ser mayor que cero y no superar 100 millones de pesos.',
      );
    }
  }

  let fecha: string | null = null;
  const crudoFecha = entrada.fecha;
  if (!valorNuloOIndefinido(crudoFecha)) {
    if (typeof crudoFecha !== 'string' || !esFechaIsoReal(crudoFecha)) {
      errores.push(
        'La fecha debe ser una fecha ISO real con formato YYYY-MM-DD.',
      );
    } else if (crudoFecha > hoyEnBogota()) {
      errores.push('La fecha no puede ser futura en la zona America/Bogota.');
    } else {
      fecha = crudoFecha;
    }
  }

  let medio: LecturaComprobante['medio'] = null;
  const crudoMedio = entrada.medio;
  if (!valorNuloOIndefinido(crudoMedio)) {
    medio =
      typeof crudoMedio === 'string' &&
      MEDIOS_COMPROBANTE.includes(
        crudoMedio as (typeof MEDIOS_COMPROBANTE)[number],
      )
        ? (crudoMedio as LecturaComprobante['medio'])
        : 'DESCONOCIDO';
  }

  let numeroAprobacion: string | null = null;
  const crudoNumero = entrada.numero_aprobacion;
  if (!valorNuloOIndefinido(crudoNumero)) {
    if (
      typeof crudoNumero !== 'string' ||
      !/^[a-z\d]{4,40}$/i.test(crudoNumero)
    ) {
      errores.push(
        'El número de aprobación debe tener entre 4 y 40 caracteres alfanuméricos.',
      );
    } else {
      numeroAprobacion = crudoNumero;
    }
  }

  let referencia: string | null = null;
  const crudaReferencia = entrada.referencia;
  if (!valorNuloOIndefinido(crudaReferencia)) {
    if (typeof crudaReferencia !== 'string' || crudaReferencia.length > 60) {
      errores.push('La referencia debe ser texto de hasta 60 caracteres.');
    } else {
      referencia = crudaReferencia;
    }
  }

  if (errores.length > 0) return { ok: false, errores };
  return {
    ok: true,
    lectura: {
      monto_centavos: montoCentavos,
      fecha,
      medio,
      numero_aprobacion: numeroAprobacion,
      referencia,
    },
  };
}
