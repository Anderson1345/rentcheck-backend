import { createHash, createHmac } from 'crypto';

/**
 * Etiqueta de dominio de la clave de las referencias de pago: la clave se deriva del secreto JWT
 * (el mismo mecanismo que los códigos de correo, `hashCodigoCorreo`) con esta etiqueta propia, así
 * que no se reutiliza el secreto tal cual ni una referencia sirve como otro hash del sistema.
 */
const PREFIJO_DOMINIO = 'rentcheck/referencia-pago-v1|';

/** Alfabeto Crockford en base 32: sin I, L, O ni U (no se confunden al copiarlas o dictarlas). */
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const CARACTERES = 10;
const BITS_POR_CARACTER = 5;

/** `AAAA-MM-01` del mes calendario (UTC) del período: cualquier día del mes da la misma referencia. */
function primerDiaDelMes(periodo: Date): string {
  const anio = periodo.getUTCFullYear().toString().padStart(4, '0');
  const mes = (periodo.getUTCMonth() + 1).toString().padStart(2, '0');
  return `${anio}-${mes}-01`;
}

/**
 * Referencia de pago de un período de un contrato: "REF-XXXXX-XXXXX" (10 caracteres Crockford).
 * Es una función pura y determinista del contrato y del período (HMAC-SHA256 con una clave derivada
 * del secreto), así que se puede mostrar antes de que exista el pago y no hace falta guardarla. No
 * contiene el id del contrato en claro y no se puede calcular sin el secreto. Tiene un formato
 * distinto del código de acceso `RC-XXXX-XXXX` para que no se confundan.
 */
export function referenciaPago(
  secreto: string,
  contratoId: string,
  periodo: Date,
): string {
  const clave = createHash('sha256')
    .update(`${PREFIJO_DOMINIO}${secreto}`)
    .digest();
  const huella = createHmac('sha256', clave)
    .update(`${contratoId}|${primerDiaDelMes(periodo)}`)
    .digest();

  // Los 50 bits más altos de los primeros 7 bytes, en diez grupos de 5 bits.
  let acumulado = 0n;
  for (let i = 0; i < 7; i += 1) {
    acumulado = (acumulado << 8n) | BigInt(huella[i]);
  }
  acumulado >>= BigInt(56 - CARACTERES * BITS_POR_CARACTER);

  let texto = '';
  for (let i = CARACTERES - 1; i >= 0; i -= 1) {
    const grupo = Number((acumulado >> BigInt(i * BITS_POR_CARACTER)) & 31n);
    texto += ALFABETO[grupo];
  }
  return `REF-${texto.slice(0, 5)}-${texto.slice(5)}`;
}
