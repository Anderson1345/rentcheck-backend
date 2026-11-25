import { normalizarMontoCop } from './normalizar-monto';
import { LecturaComprobante, MEDIOS_COMPROBANTE } from './tipos';

export type AdvertenciaLectura =
  | 'MONTO_INVALIDO'
  | 'MONTO_FUERA_DE_RANGO'
  | 'FECHA_INVALIDA'
  | 'FECHA_FUTURA'
  | 'APROBACION_INVALIDA'
  | 'REFERENCIA_INVALIDA';

export type ResultadoValidacionLectura =
  | {
      ok: true;
      lectura: LecturaComprobante;
      advertencias: AdvertenciaLectura[];
    }
  | { ok: false; errores: string[] };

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

function esValorNulo(valor: unknown): boolean {
  return valor === null || valor === undefined;
}

export function validarLectura(entrada: unknown): ResultadoValidacionLectura {
  if (!esRegistro(entrada)) {
    return { ok: false, errores: ['La lectura debe ser un objeto.'] };
  }

  const advertencias: AdvertenciaLectura[] = [];
  const crudoMonto = entrada.monto_centavos;
  let montoCentavos: number | null = null;
  if (!esValorNulo(crudoMonto)) {
    if (typeof crudoMonto === 'number' && Number.isSafeInteger(crudoMonto)) {
      montoCentavos = crudoMonto;
    } else if (typeof crudoMonto === 'string') {
      montoCentavos = normalizarMontoCop(crudoMonto);
    }
    if (montoCentavos === null) {
      advertencias.push('MONTO_INVALIDO');
    } else if (montoCentavos <= 0 || montoCentavos > 10_000_000_000) {
      montoCentavos = null;
      advertencias.push('MONTO_FUERA_DE_RANGO');
    }
  }

  let fecha: string | null = null;
  const crudoFecha = entrada.fecha;
  if (!esValorNulo(crudoFecha)) {
    if (typeof crudoFecha !== 'string' || !esFechaIsoReal(crudoFecha)) {
      advertencias.push('FECHA_INVALIDA');
    } else if (crudoFecha > hoyEnBogota()) {
      advertencias.push('FECHA_FUTURA');
    } else {
      fecha = crudoFecha;
    }
  }

  let medio: LecturaComprobante['medio'] = null;
  const crudoMedio = entrada.medio;
  if (!esValorNulo(crudoMedio)) {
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
  if (!esValorNulo(crudoNumero)) {
    if (typeof crudoNumero !== 'string') {
      advertencias.push('APROBACION_INVALIDA');
    } else {
      const numeroNormalizado = crudoNumero.replace(/[\s-]/g, '');
      if (!/^[a-z\d]{4,40}$/i.test(numeroNormalizado)) {
        advertencias.push('APROBACION_INVALIDA');
      } else {
        numeroAprobacion = numeroNormalizado;
      }
    }
  }

  let referencia: string | null = null;
  const crudaReferencia = entrada.referencia;
  if (!esValorNulo(crudaReferencia)) {
    if (typeof crudaReferencia !== 'string' || crudaReferencia.length > 60) {
      advertencias.push('REFERENCIA_INVALIDA');
    } else {
      referencia = crudaReferencia;
    }
  }

  return {
    ok: true,
    lectura: {
      monto_centavos: montoCentavos,
      fecha,
      medio,
      numero_aprobacion: numeroAprobacion,
      referencia,
    },
    advertencias,
  };
}
