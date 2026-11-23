import { clasificarEstadoWompi, EstadoWompi } from './estados-wompi';

export type ResultadoExtraccionTransaccion =
  | {
      ok: true;
      datos: {
        evento: string;
        transaccionId: string;
        referencia: string;
        montoCentavos: number;
        moneda: 'COP';
        estado: EstadoWompi;
      };
    }
  | {
      ok: false;
      motivo:
        'CUERPO_INVALIDO' | 'EVENTO_NO_SOPORTADO' | 'TRANSACCION_INVALIDA';
    };

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

export function extraerTransaccionDeEvento(
  cuerpo: unknown,
): ResultadoExtraccionTransaccion {
  try {
    if (!esObjeto(cuerpo)) {
      return { ok: false, motivo: 'CUERPO_INVALIDO' };
    }
    if (cuerpo.event !== 'transaction.updated') {
      return { ok: false, motivo: 'EVENTO_NO_SOPORTADO' };
    }

    const data = cuerpo.data;
    if (!esObjeto(data) || !esObjeto(data.transaction)) {
      return { ok: false, motivo: 'TRANSACCION_INVALIDA' };
    }
    const transaccion = data.transaction;
    const {
      id,
      reference,
      amount_in_cents: amount,
      currency,
      status,
    } = transaccion;

    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      id.trim() !== id ||
      typeof reference !== 'string' ||
      reference.length === 0 ||
      reference.trim() !== reference ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      currency !== 'COP'
    ) {
      return { ok: false, motivo: 'TRANSACCION_INVALIDA' };
    }

    return {
      ok: true,
      datos: {
        evento: 'transaction.updated',
        transaccionId: id,
        referencia: reference,
        montoCentavos: amount,
        moneda: 'COP',
        estado: clasificarEstadoWompi(status).estado,
      },
    };
  } catch {
    return { ok: false, motivo: 'CUERPO_INVALIDO' };
  }
}
