import { BadRequestException } from '@nestjs/common';
import type { TipoDocumentoIdentidad } from '@prisma/client';
import {
  normalizarCedula,
  normalizarDocumento,
} from '../documento-identidad.util';

export { normalizarCedula };

/**
 * Normaliza la cédula y valida su largo (5 a 20 caracteres alfanuméricos).
 * Es la misma validación de `POST /inquilinos` y de `inquilino_nuevo` cuando
 * nadie dijo el tipo: así están guardadas las de siempre (BK4 J5).
 */
export function normalizarYValidarCedula(valor: string): string {
  const cedula = normalizarCedula(valor);
  if (cedula.length < 5 || cedula.length > 20) {
    throw new BadRequestException(
      'La cédula debe tener entre 5 y 20 caracteres alfanuméricos.',
    );
  }
  return cedula;
}

/** Con el tipo, la validación de ese tipo; sin él, la de siempre. */
export const normalizarSegunTipo = (
  tipo: TipoDocumentoIdentidad | null | undefined,
  valor: string,
): string =>
  tipo ? normalizarDocumento(tipo, valor) : normalizarYValidarCedula(valor);

/**
 * Datos del inquilino tal como los escribe el arrendador: nombre y teléfono
 * sin espacios sobrantes (y no vacíos) y cédula normalizada. La validación
 * ocurre antes de tocar la base de datos.
 */
export function normalizarYValidarDatosInquilino(datos: {
  nombre: string;
  cedula: string;
  telefono: string;
  tipo_documento?: TipoDocumentoIdentidad | null;
}): {
  nombre: string;
  cedula: string;
  telefono: string;
  tipo_documento: TipoDocumentoIdentidad | null;
} {
  const nombre = datos.nombre.trim();
  const telefono = datos.telefono.trim();
  if (!nombre || !telefono) {
    throw new BadRequestException({
      codigo: 'INQUILINO_DATOS_INVALIDOS',
      mensaje: 'El nombre y el teléfono del inquilino no pueden estar vacíos.',
    });
  }
  const tipo_documento = datos.tipo_documento ?? null;
  return {
    nombre,
    cedula: normalizarSegunTipo(tipo_documento, datos.cedula),
    telefono,
    tipo_documento,
  };
}

/**
 * Como `normalizarYValidarDatosInquilino`, pero para correcciones parciales:
 * solo normaliza y valida los campos que llegan (mismas reglas y mismo error).
 * El número y el tipo se completan entre sí con lo que ya había: quien llama
 * decide qué hacer si llegó uno solo.
 */
export function normalizarCamposInquilino(datos: {
  nombre?: string;
  cedula?: string;
  telefono?: string;
  tipo_documento?: TipoDocumentoIdentidad | null;
}): {
  nombre?: string;
  cedula?: string;
  telefono?: string;
  tipo_documento?: TipoDocumentoIdentidad;
} {
  const nombre = datos.nombre?.trim();
  const telefono = datos.telefono?.trim();
  if (nombre === '' || telefono === '') {
    throw new BadRequestException({
      codigo: 'INQUILINO_DATOS_INVALIDOS',
      mensaje: 'El nombre y el teléfono del inquilino no pueden estar vacíos.',
    });
  }
  return {
    ...(nombre !== undefined ? { nombre } : {}),
    ...(telefono !== undefined ? { telefono } : {}),
    ...(datos.cedula != null
      ? { cedula: normalizarSegunTipo(datos.tipo_documento, datos.cedula) }
      : {}),
    ...(datos.tipo_documento ? { tipo_documento: datos.tipo_documento } : {}),
  };
}
