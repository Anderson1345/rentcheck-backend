import { TipoDocumentoEmitido } from '@prisma/client';
import { randomBytes } from 'crypto';

/** Alfabeto del código de verificación: 32 símbolos sin I, O, 0 ni 1 (no se confunden al leerlos). */
export const ALFABETO_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** 20 símbolos × 5 bits = 100 bits (el mínimo pedido es 80). */
export const LARGO_CODIGO = 20;

const FORMATO_CODIGO = new RegExp(`^[${ALFABETO_CODIGO}]{${LARGO_CODIGO}}$`);

/** URL pública del backend si la variable `URL_PUBLICA_BACKEND` falta o está vacía. */
export const URL_PUBLICA_POR_DEFECTO =
  'https://rentcheck-backend-9zb6.onrender.com';

const PREFIJO_ETIQUETA: Record<TipoDocumentoEmitido, string> = {
  RECIBO: 'R',
  PAZ_Y_SALVO: 'PS',
  ACUERDO_PAGO: 'AP',
};

/** Página pública y carpeta del bucket de cada tipo. */
const LUGAR: Record<TipoDocumentoEmitido, { pagina: string; carpeta: string }> =
  {
    RECIBO: { pagina: 'recibo', carpeta: 'recibos' },
    PAZ_Y_SALVO: { pagina: 'paz-y-salvo', carpeta: 'paz-y-salvo' },
    ACUERDO_PAGO: { pagina: 'acuerdo-de-pago', carpeta: 'acuerdos-de-pago' },
  };

/** "R-000123": prefijo del tipo y el número con 6 dígitos (más de 6 no se recorta). */
export function etiquetaDocumento(
  tipo: TipoDocumentoEmitido,
  numero: number,
): string {
  return `${PREFIJO_ETIQUETA[tipo]}-${String(numero).padStart(6, '0')}`;
}

/**
 * Código aleatorio con el que se verifica un documento (va en el QR). Sale SOLO de `crypto.randomBytes`:
 * no se deriva del número, del pago ni de ningún dato del documento. 256 es múltiplo de 32, así que
 * `byte & 31` reparte los símbolos sin sesgo.
 */
export function generarCodigoVerificacion(): string {
  let codigo = '';
  for (const byte of randomBytes(LARGO_CODIGO)) {
    codigo += ALFABETO_CODIGO[byte & 31];
  }
  return codigo;
}

export function normalizarCodigoVerificacion(texto: string): string {
  return texto.trim().toUpperCase();
}

export function esCodigoVerificacionValido(texto: string): boolean {
  return FORMATO_CODIGO.test(texto);
}

/** Base de las direcciones públicas del servidor, sin barra final. */
export function urlBasePublica(): string {
  const base = (process.env.URL_PUBLICA_BACKEND ?? '')
    .trim()
    .replace(/\/+$/, '');
  return base === '' ? URL_PUBLICA_POR_DEFECTO : base;
}

/**
 * Enlace público de verificación (el del QR): `${URL_PUBLICA_BACKEND}/verificar/recibo/${codigo}`, y la
 * página de `LUGAR` para los demás tipos (sin barra final en la base). Sin tipo, el del recibo.
 */
export function urlVerificacion(
  codigo: string,
  tipo: TipoDocumentoEmitido = TipoDocumentoEmitido.RECIBO,
): string {
  return `${urlBasePublica()}/verificar/${LUGAR[tipo].pagina}/${codigo}`;
}

/**
 * Ruta del PDF en el bucket: la genera el servidor, nunca el cliente. Lleva los primeros 10 caracteres
 * de la huella para que dos intentos con el mismo número (carrera entre instancias o un huérfano de un
 * fallo anterior) nunca choquen en el almacenamiento: la unicidad la decide la base de datos.
 */
export function rutaDeDocumento(
  arrendadorId: string,
  tipo: TipoDocumentoEmitido,
  numero: number,
  hashSha256: string,
): string {
  const nombre = tipo.toLowerCase().replace(/_/g, '-');
  return `${LUGAR[tipo].carpeta}/${arrendadorId}/${nombre}-${String(numero).padStart(6, '0')}-${hashSha256.slice(0, 10)}.pdf`;
}
