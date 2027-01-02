import type { TipoDocumentoIdentidad } from '@prisma/client';
import { documentoCompleto } from '../common/documento-identidad.util';

/** Una de las partes, como la nombran los contratos y los otrosíes. */
export interface ParteDelContrato {
  nombre: string;
  /** null solo en quien arrienda y no lo ha puesto en su perfil. */
  cedula: string | null;
  /** Sin él, cédula de ciudadanía: el texto es el de siempre. */
  tipo_documento?: TipoDocumentoIdentidad | null;
}

/**
 * Lo que va entre el nombre y «en adelante se denominará» (BK4 J5). Con cédula de ciudadanía es, byte por byte, el texto de
 * antes (`texto-con-cedula.spec.ts`). Con NIT no se supone que sea una persona.
 */
export function identificacionDeParte({
  cedula,
  tipo_documento,
}: ParteDelContrato): string {
  const numero = cedula?.trim();
  if (!numero || !tipo_documento || tipo_documento === 'CC') {
    return `identificado(a) con cédula de ciudadanía No. ${numero || '[cédula pendiente de registrar]'}, quien`;
  }
  const documento = documentoCompleto(tipo_documento, numero);
  return tipo_documento === 'NIT'
    ? `con ${documento}, que`
    : `identificado(a) con ${documento}, quien`;
}
