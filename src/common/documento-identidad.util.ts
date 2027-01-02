import { BadRequestException } from '@nestjs/common';
import { TipoDocumentoIdentidad } from '@prisma/client';

/** Solo letras y números, en mayúsculas: así se ha guardado siempre una cédula. */
export function normalizarCedula(valor: string): string {
  return valor
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** Lo que identifica a una persona (BK4 J5). Sin tipo es cédula de ciudadanía, como todo lo de antes. */
export interface Documento {
  numero: string | null | undefined;
  tipo: TipoDocumentoIdentidad | null | undefined;
}

const NOMBRE: Record<TipoDocumentoIdentidad, string> = {
  CC: 'cédula de ciudadanía',
  CE: 'cédula de extranjería',
  PPT: 'permiso por protección temporal',
  PASAPORTE: 'pasaporte',
  NIT: 'NIT',
};

const COMO_SE_ESCRIBE: Record<TipoDocumentoIdentidad, string> = {
  CC: 'La cédula de ciudadanía lleva solo números, entre 5 y 10.',
  CE: 'La cédula de extranjería lleva solo números, entre 5 y 10.',
  PPT: 'El permiso por protección temporal lleva solo números, entre 5 y 15.',
  PASAPORTE: 'El pasaporte lleva letras y números, entre 5 y 20.',
  NIT: 'Escribe el NIT con guion y su dígito de verificación, por ejemplo 890903938-8. Revisa que el dígito esté bien.',
};

export function documentoInvalido(
  tipo: TipoDocumentoIdentidad,
): BadRequestException {
  return new BadRequestException({
    codigo: 'DOCUMENTO_INVALIDO',
    mensaje: COMO_SE_ESCRIBE[tipo],
    detalles: { tipo_documento: tipo },
  });
}

export const documentoSinNumero = () =>
  new BadRequestException({
    codigo: 'DOCUMENTO_SIN_NUMERO',
    mensaje: 'Escribe también el número del documento.',
  });

/** Sin nombrar el tipo guardado: a quien ayuda no se le dice (BK4 J3). */
export const numeroDeOtroTipo = () =>
  new BadRequestException({
    codigo: 'DOCUMENTO_INVALIDO',
    mensaje:
      'Ese número no sirve para el tipo de documento que ya está guardado. Escribe también el tipo.',
  });

const PESOS_DEL_NIT = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43];

/** El de la DIAN, para un NIT de hasta 10 números. */
export function digitoDeVerificacion(nit: string): number {
  const resto =
    [...nit]
      .reverse()
      .reduce((suma, n, i) => suma + Number(n) * PESOS_DEL_NIT[i], 0) % 11;
  return resto < 2 ? resto : 11 - resto;
}

/**
 * Se guarda sin puntos y SIEMPRE con guion y dígito de verificación: `890.903.938-8` y `8909039388` son el mismo, y lo
 * guardado se puede volver a enviar tal cual. Sin guion solo se acepta si no hay duda de cuál es el dígito: 10 números de una empresa (empieza por 8 o 9) u 11
 * de una cédula nueva (empieza por 1). En los demás casos podría faltar, y suponerlo guardaría el NIT de otra persona.
 */
function normalizarNit(valor: string): string | null {
  const conGuion = /^([\d., ]+)[-–]\s*(\d)$/.exec(valor);
  const seguido = valor.replace(/[., ]/g, '');
  const [base, digito] = conGuion
    ? [conGuion[1].replace(/[., ]/g, ''), conGuion[2]]
    : /^([89]\d{9}|1\d{10})$/.test(seguido)
      ? [seguido.slice(0, -1), seguido.slice(-1)]
      : ['', ''];
  return /^[1-9]\d{5,9}$/.test(base) &&
    digitoDeVerificacion(base) === Number(digito)
    ? `${base}-${digito}`
    : null;
}

function normalizado(
  tipo: TipoDocumentoIdentidad,
  valor: string,
): string | null {
  if (tipo === 'NIT') return normalizarNit(valor);
  const numero =
    tipo === 'PASAPORTE'
      ? valor.toUpperCase().replace(/[.\s-]/g, '')
      : valor.replace(/[.,\s]/g, '');
  const forma =
    tipo === 'PASAPORTE'
      ? /^[A-Z0-9]{5,20}$/
      : tipo === 'PPT'
        ? /^\d{5,15}$/
        : /^\d{5,10}$/;
  return forma.test(numero) ? numero : null;
}

/** El número como se guarda. 400 `DOCUMENTO_INVALIDO` si no es de ese tipo. */
export function normalizarDocumento(
  tipo: TipoDocumentoIdentidad,
  valor: string,
): string {
  const numero = normalizado(tipo, valor.trim());
  if (numero === null) throw documentoInvalido(tipo);
  return numero;
}

/** El tipo que se devuelve junto al número: null si no hay número, y CC si nadie dijo cuál. */
export const queDocumentoEs = (
  numero: Documento['numero'],
  tipo: Documento['tipo'],
): TipoDocumentoIdentidad | null =>
  numero?.trim() ? (tipo ?? TipoDocumentoIdentidad.CC) : null;

/** «cédula de extranjería n.º 345678». */
export const documentoCompleto = (
  tipo: Documento['tipo'],
  numero: string,
): string => `${NOMBRE[tipo ?? 'CC']} n.º ${numero.trim()}`;

/** Quien arrienda y nunca dijo el tipo pudo escribir un NIT donde decía cédula: no se asegura cuál es. */
export const documentoDeQuienArrienda = (
  tipo: Documento['tipo'],
  numero: string,
): string =>
  tipo ? documentoCompleto(tipo, numero) : `cédula o NIT n.º ${numero.trim()}`;

const tipoDe = ({ tipo }: Documento) => tipo ?? TipoDocumentoIdentidad.CC;

/** Solo lo que dice el número: los signos no cuentan. */
const mismoNumero = (a: Documento, b: Documento) =>
  !!a.numero &&
  !!b.numero &&
  normalizarCedula(a.numero) === normalizarCedula(b.numero);

/** La misma persona: tipo y número. Dos sin número nunca lo son. */
export const elMismoDocumento = (a: Documento, b: Documento): boolean =>
  mismoNumero(a, b) && tipoDe(a) === tipoDe(b);

/** El número coincide y el tipo no: parece la misma persona y no lo es. */
export const mismoNumeroOtroTipo = (a: Documento, b: Documento): boolean =>
  mismoNumero(a, b) && tipoDe(a) !== tipoDe(b);

/**
 * Una corrección que puede traer el número, el tipo o los dos. Nunca deja una pareja que no sirve: lo que falta se toma de
 * lo que ya había y la pareja se valida completa. El tipo solo cambia si alguien lo dijo, y sin ningún tipo se valida
 * `comoSiempre`.
 */
export function documentoCorregido(
  antes: Documento,
  llega: { cedula?: string | null; tipo_documento?: Documento['tipo'] },
  comoSiempre: (valor: string) => string,
): { numero: string | null; tipo: TipoDocumentoIdentidad | null } {
  const igual = { numero: antes.numero ?? null, tipo: antes.tipo ?? null };
  const tipo = llega.tipo_documento ?? igual.tipo;
  const escrito = llega.cedula ?? null;
  if (escrito === null && !llega.tipo_documento) return igual;
  const numero = escrito ?? igual.numero;
  if (!numero?.trim()) throw documentoSinNumero();
  if (tipo === null) return { numero: comoSiempre(numero), tipo };
  const bien = normalizado(tipo, numero.trim());
  if (bien !== null) return { numero: bien, tipo };
  if (llega.tipo_documento) throw documentoInvalido(tipo);
  throw numeroDeOtroTipo();
}
