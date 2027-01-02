import { ProveedorPagoEnLinea } from '@prisma/client';

export const MODOS_PAGO_EN_LINEA = [
  'desactivado',
  'de_mentira',
  'wompi_pruebas',
] as const;
export type ModoPagoEnLinea = (typeof MODOS_PAGO_EN_LINEA)[number];

export interface LlavesDePrueba {
  publica: string;
  privada: string;
  eventos: string;
  integridad: string;
}

/** Cada modo encendido dice su proveedor; con el de Wompi van además sus cuatro llaves de prueba. */
export type ConfiguracionPagoEnLinea =
  | { modo: 'desactivado'; proveedor: null }
  | { modo: 'de_mentira'; proveedor: 'DE_MENTIRA' }
  | {
      modo: 'wompi_pruebas';
      proveedor: 'WOMPI_PRUEBAS';
      llaves: LlavesDePrueba;
    };

export const CONFIGURACION_PAGO_EN_LINEA = Symbol('ConfiguracionPagoEnLinea');

/** Lo que distingue una llave de prueba de una de producción es cómo empieza. */
const VARIABLES = {
  publica: ['WOMPI_LLAVE_PUBLICA', 'pub_test_'],
  privada: ['WOMPI_LLAVE_PRIVADA', 'prv_test_'],
  eventos: ['WOMPI_SECRETO_EVENTOS', 'test_events_'],
  integridad: ['WOMPI_SECRETO_INTEGRIDAD', 'test_integrity_'],
} as const satisfies Record<keyof LlavesDePrueba, readonly [string, string]>;

type Entorno = Record<string, string | undefined>;

/** La llave, `null` si no está. Cualquiera que no sea de prueba impide el arranque, también con los pagos apagados (R25). */
function llaveDePrueba(
  env: Entorno,
  [variable, prefijo]: readonly [string, string],
): string | null {
  const valor = env[variable];
  if (valor === undefined || valor === '') return null;
  const resto = valor.slice(prefijo.length);
  if (!valor.startsWith(prefijo) || !/^[A-Za-z0-9_-]+$/.test(resto)) {
    throw new Error(
      `${variable} no es una llave de prueba: debe empezar por ${prefijo}. Aquí no se mueve plata de verdad.`,
    );
  }
  return valor;
}

/**
 * Se lee al arrancar. Sin `PAGOS_EN_LINEA` (o vacía), todo queda apagado. Un valor raro o una llave que no sea de prueba
 * impide el arranque; los mensajes nombran la variable y nunca su valor.
 */
export function leerConfiguracionPagoEnLinea(
  env: Entorno,
): ConfiguracionPagoEnLinea {
  const modo = (env.PAGOS_EN_LINEA || 'desactivado') as ModoPagoEnLinea;
  if (!MODOS_PAGO_EN_LINEA.includes(modo)) {
    throw new Error(
      `PAGOS_EN_LINEA no es válido: usa ${MODOS_PAGO_EN_LINEA.join(', ')} (o deja la variable sin definir).`,
    );
  }
  const publica = llaveDePrueba(env, VARIABLES.publica);
  const privada = llaveDePrueba(env, VARIABLES.privada);
  const eventos = llaveDePrueba(env, VARIABLES.eventos);
  const integridad = llaveDePrueba(env, VARIABLES.integridad);
  if (modo === 'desactivado') return { modo, proveedor: null };
  if (modo === 'de_mentira') {
    return { modo, proveedor: ProveedorPagoEnLinea.DE_MENTIRA };
  }
  if (!publica || !privada || !eventos || !integridad) {
    const faltan = Object.values(VARIABLES)
      .map(([variable]) => variable)
      .filter((variable) => !env[variable]);
    throw new Error(
      `Con PAGOS_EN_LINEA=wompi_pruebas falta ${faltan.join(', ')}.`,
    );
  }
  return {
    modo,
    proveedor: ProveedorPagoEnLinea.WOMPI_PRUEBAS,
    llaves: { publica, privada, eventos, integridad },
  };
}

/** Para `GET /auth/capacidades`. */
export const pagoEnLineaActivo = (env: Entorno = process.env): boolean =>
  leerConfiguracionPagoEnLinea(env).modo !== 'desactivado';
