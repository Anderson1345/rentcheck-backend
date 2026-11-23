import {
  CUOTA_GLOBAL_DIA_POR_DEFECTO,
  CUOTA_USUARIO_DIA_POR_DEFECTO,
  MODELO_FALSO,
  MODELO_GEMINI_POR_DEFECTO,
  MODELO_GROQ_POR_DEFECTO,
  TIEMPO_MAXIMO_MS_POR_DEFECTO,
} from './ia.constants';

export type ProveedorIa = 'falso' | 'groq' | 'gemini';

export interface ConfiguracionIa {
  /** null = IA apagada (valor por defecto). */
  proveedor: ProveedorIa | null;
  apiKey?: string;
  modeloTexto: string;
  modeloVision: string;
  tiempoMaximoMs: number;
  cuotaUsuarioDia: number;
  cuotaGlobalDia: number;
}

const PROVEEDORES: readonly ProveedorIa[] = ['falso', 'groq', 'gemini'];

const MODELO_POR_PROVEEDOR: Record<ProveedorIa, string> = {
  falso: MODELO_FALSO,
  groq: MODELO_GROQ_POR_DEFECTO,
  gemini: MODELO_GEMINI_POR_DEFECTO,
};

function enteroPositivo(
  env: Record<string, string | undefined>,
  variable: string,
  porDefecto: number,
): number {
  const valor = env[variable]?.trim();
  if (!valor) return porDefecto;
  if (!/^[1-9]\d*$/.test(valor) || !Number.isSafeInteger(Number(valor))) {
    throw new Error(`${variable} debe ser un entero positivo.`);
  }
  return Number(valor);
}

/**
 * Lee y valida las variables de IA. Sin `IA_PROVEEDOR` (o vacía) la IA queda
 * APAGADA: el sistema funciona exactamente como sin ella. Un error aquí impide
 * el arranque; los mensajes nombran las variables pero nunca imprimen valores
 * (ni claves).
 *
 * Cuotas por defecto: 120 por usuario y 800 globales al día (un mensaje del
 * asistente puede gastar hasta 4 llamadas; el global queda por debajo de 1.000).
 */
export function leerConfiguracionIa(
  env: Record<string, string | undefined>,
): ConfiguracionIa {
  const valor = env.IA_PROVEEDOR?.trim();
  const tiempoMaximoMs = enteroPositivo(
    env,
    'IA_TIEMPO_MAXIMO_MS',
    TIEMPO_MAXIMO_MS_POR_DEFECTO,
  );
  const cuotaUsuarioDia = enteroPositivo(
    env,
    'IA_CUOTA_USUARIO_DIA',
    CUOTA_USUARIO_DIA_POR_DEFECTO,
  );
  const cuotaGlobalDia = enteroPositivo(
    env,
    'IA_CUOTA_GLOBAL_DIA',
    CUOTA_GLOBAL_DIA_POR_DEFECTO,
  );

  if (!valor) {
    return {
      proveedor: null,
      modeloTexto: env.IA_MODELO_TEXTO?.trim() ?? '',
      modeloVision: env.IA_MODELO_VISION?.trim() ?? '',
      tiempoMaximoMs,
      cuotaUsuarioDia,
      cuotaGlobalDia,
    };
  }

  if (!PROVEEDORES.includes(valor as ProveedorIa)) {
    throw new Error(
      `IA_PROVEEDOR no es válido: usa ${PROVEEDORES.join(', ')} (o deja la variable sin definir).`,
    );
  }
  const proveedor = valor as ProveedorIa;

  if (proveedor === 'falso' && env.NODE_ENV === 'production') {
    throw new Error(
      'IA_PROVEEDOR=falso no se permite en producción (devolvería datos inventados). Usa groq o gemini, o deja la variable sin definir.',
    );
  }

  let apiKey: string | undefined;
  if (proveedor === 'groq' || proveedor === 'gemini') {
    const variable = proveedor === 'groq' ? 'GROQ_API_KEY' : 'GEMINI_API_KEY';
    apiKey = env[variable]?.trim();
    if (!apiKey) {
      throw new Error(`IA_PROVEEDOR=${proveedor} requiere ${variable}.`);
    }
  }

  const porDefecto = MODELO_POR_PROVEEDOR[proveedor];
  return {
    proveedor,
    ...(apiKey ? { apiKey } : {}),
    modeloTexto: env.IA_MODELO_TEXTO?.trim() || porDefecto,
    modeloVision: env.IA_MODELO_VISION?.trim() || porDefecto,
    tiempoMaximoMs,
    cuotaUsuarioDia,
    cuotaGlobalDia,
  };
}
