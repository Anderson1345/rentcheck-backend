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
/**
 * Cuotas por día de Bogotá. Un mensaje del asistente puede gastar hasta 4 llamadas al modelo, así que 120 por
 * usuario son unos 30 mensajes al día. El global se mantiene por debajo de 1.000 (el límite diario gratuito
 * de Groq por modelo, verificado el 22/11/2026): 800 deja margen para reintentos y para otras tareas.
 */
export const CUOTA_USUARIO_DIA_POR_DEFECTO = 120;
export const CUOTA_GLOBAL_DIA_POR_DEFECTO = 800;

/** Vigencia de una respuesta en la caché en memoria. */
export const VIGENCIA_CACHE_MS = 24 * 60 * 60 * 1000;
/** Máximo de respuestas en la caché en memoria. */
export const MAXIMO_ENTRADAS_CACHE = 200;

/** Un 429 del proveedor solo se espera si su Retry-After es de este tiempo o menos (RP10-A: antes 3 s). */
export const ESPERA_MAXIMA_429_MS = 8000;
/** Espera cuando el proveedor responde 429 sin Retry-After. */
export const ESPERA_429_SIN_CABECERA_MS = 1000;
/**
 * Presupuesto de espera por 429 de UN mensaje del asistente (que puede hacer hasta 4 llamadas al modelo):
 * máximo 2 esperas y 12 s en total. Superado, se responde 429 IA_PROVEEDOR_OCUPADO sin esperar más.
 */
export const MAXIMO_ESPERAS_POR_MENSAJE = 2;
export const PRESUPUESTO_ESPERA_MS = 12_000;

/** Tope de tokens de la respuesta (una extracción JSON es corta). */
export const MAXIMO_TOKENS_RESPUESTA = 2048;

/** Frase que se agrega a la instrucción de sistema: los proveedores en modo JSON la exigen. */
export const PIDE_JSON =
  'Responde únicamente con un objeto JSON válido, sin texto adicional.';
