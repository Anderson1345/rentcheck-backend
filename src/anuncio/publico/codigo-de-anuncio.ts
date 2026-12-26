import { urlBasePublica } from '../../recibo/recibo.util';

/** El código de una dirección, tal como lo escribió o lo copió alguien; null si no puede ser uno. */
export function codigoDeAnuncio(texto: string): string | null {
  const codigo = texto.trim().toUpperCase();
  return /^[A-Z0-9]{4,20}$/.test(codigo) ? codigo : null;
}

/** La página pública de un anuncio: la que lleva el QR del letrero y la que se comparte. */
export const urlDelAnuncio = (codigo: string): string =>
  `${urlBasePublica()}/a/${codigo}`;
