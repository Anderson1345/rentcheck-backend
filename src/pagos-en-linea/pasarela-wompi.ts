import { calcularFirmaIntegridad } from './firma-wompi';
import { clasificarEstadoWompi, type EstadoWompi } from './estados-wompi';
import type { LlavesDePrueba } from './configuracion';

// Fijas en el código (R25): no hay variable que las cambie a producción.
const API_DE_PRUEBAS = 'https://sandbox.wompi.co/v1';
const PAGINA_DE_PAGO = 'https://checkout.wompi.co/p/';
const TIEMPO_LIMITE_MS = 6_000;
const MAXIMO_RESPUESTA = 200_000;

/** Lo que dice el proveedor de una transacción. */
export interface Transaccion {
  transaccion_id: string;
  referencia: string;
  valor_centavos: number;
  moneda: string;
  estado: EstadoWompi;
}

/** No contestó, o lo que contestó no se entiende. No lleva nada de la petición ni de la respuesta. */
export class PasarelaSinRespuesta extends Error {
  constructor() {
    super('La pasarela de prueba no respondió.');
  }
}

function leerTransaccion(valor: unknown): Transaccion | null {
  if (typeof valor !== 'object' || valor === null) return null;
  const t = valor as Record<string, unknown>;
  return typeof t.id === 'string' &&
    /^[\w-]{1,100}$/.test(t.id) &&
    typeof t.reference === 'string' &&
    typeof t.amount_in_cents === 'number' &&
    typeof t.currency === 'string'
    ? {
        transaccion_id: t.id,
        referencia: t.reference,
        valor_centavos: t.amount_in_cents,
        moneda: t.currency,
        estado: clasificarEstadoWompi(t.status).estado,
      }
    : null;
}

/** Con `fetch`, tiempo límite y sin seguir redirecciones: la llave no sale a ninguna otra dirección. */
async function pedir(ruta: string, llaves: LlavesDePrueba): Promise<unknown> {
  try {
    const respuesta = await fetch(`${API_DE_PRUEBAS}${ruta}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${llaves.privada}`,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
    });
    if (respuesta.status === 404) return null;
    if (!respuesta.ok) throw new PasarelaSinRespuesta();
    const texto = await respuesta.text();
    if (texto.length > MAXIMO_RESPUESTA) throw new PasarelaSinRespuesta();
    return (JSON.parse(texto) as { data?: unknown } | null)?.data ?? null;
  } catch {
    throw new PasarelaSinRespuesta();
  }
}

/** La transacción con ese id, o null si no existe. Nunca se llama dentro de una transacción de la base. */
export async function consultarTransaccion(
  id: string,
  llaves: LlavesDePrueba,
): Promise<Transaccion | null> {
  const t = leerTransaccion(
    await pedir(`/transactions/${encodeURIComponent(id)}`, llaves),
  );
  return t?.transaccion_id === id ? t : null;
}

/** En qué orden importan: con una referencia puede haber varias, si una no pasó y se intentó otra vez. */
const IMPORTA: EstadoWompi[] = ['APPROVED', 'VOIDED', 'PENDING'];

/** La que manda entre las de esa referencia, o null si todavía no hay ninguna. */
export async function consultarReferencia(
  referencia: string,
  llaves: LlavesDePrueba,
): Promise<Transaccion | null> {
  const lista = await pedir(
    `/transactions?reference=${encodeURIComponent(referencia)}`,
    llaves,
  );
  const suyas = (Array.isArray(lista) ? lista : [])
    .map(leerTransaccion)
    .filter((t) => t !== null)
    .filter((t) => t.referencia === referencia);
  for (const estado of IMPORTA) {
    const una = suyas.find((t) => t.estado === estado);
    if (una) return una;
  }
  return suyas.at(0) ?? null;
}

/** La página de pago de Wompi, con el valor y la referencia firmados: cambiarlos la invalida. */
export function direccionDeWompi(
  intento: { referencia: string; valor_centavos: number },
  llaves: LlavesDePrueba,
  regreso: string,
): string {
  const { referencia, valor_centavos } = intento;
  const campos = new URLSearchParams({
    'public-key': llaves.publica,
    currency: 'COP',
    'amount-in-cents': String(valor_centavos),
    reference: referencia,
    'signature:integrity': calcularFirmaIntegridad({
      referencia,
      montoCentavos: valor_centavos,
      moneda: 'COP',
      secretoIntegridad: llaves.integridad,
    }),
    'redirect-url': regreso,
  });
  return `${PAGINA_DE_PAGO}?${campos.toString()}`;
}
