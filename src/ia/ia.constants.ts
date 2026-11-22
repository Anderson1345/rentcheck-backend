/** Token de inyección de la configuración validada de la IA. */
export const CONFIG_IA = Symbol('CONFIG_IA');

/** Token de inyección del canal de IA (null cuando la IA está apagada); se sustituye en las pruebas. */
export const CANAL_IA = Symbol('CANAL_IA');

/** Modelo por defecto de Groq (texto e imagen); se cambia con IA_MODELO_TEXTO / IA_MODELO_VISION. */
export const MODELO_GROQ_POR_DEFECTO = 'qwen/qwen3.8-27b';
/** Modelo por defecto de Gemini (texto e imagen). */
export const MODELO_GEMINI_POR_DEFECTO = 'gemini-3.8-flash';
/** Nombre de modelo del canal falso. */
export const MODELO_FALSO = 'modelo-falso';

export const TIEMPO_MAXIMO_MS_POR_DEFECTO = 10_000;
export const CUOTA_USUARIO_DIA_POR_DEFECTO = 30;
export const CUOTA_GLOBAL_DIA_POR_DEFECTO = 300;

/** Vigencia de una respuesta en la caché en memoria. */
export const VIGENCIA_CACHE_MS = 24 * 60 * 60 * 1000;
/** Máximo de respuestas en la caché en memoria. */
export const MAXIMO_ENTRADAS_CACHE = 200;

/** Un 429 del proveedor solo se espera si su Retry-After es de este tiempo o menos. */
export const ESPERA_MAXIMA_429_MS = 3000;
/** Espera cuando el proveedor responde 429 sin Retry-After. */
export const ESPERA_429_SIN_CABECERA_MS = 1000;

/** Tope de tokens de la respuesta (una extracción JSON es corta). */
export const MAXIMO_TOKENS_RESPUESTA = 2048;

/** Frase que se agrega a la instrucción de sistema: los proveedores en modo JSON la exigen. */
export const PIDE_JSON =
  'Responde únicamente con un objeto JSON válido, sin texto adicional.';
