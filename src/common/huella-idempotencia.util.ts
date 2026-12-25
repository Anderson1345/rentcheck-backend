import type { ConceptoPago, MedioPago } from '@prisma/client';
import { createHash } from 'crypto';

function sha256Hex(contenido: Buffer | string): string {
  return createHash('sha256').update(contenido).digest('hex');
}

/** La huella de un archivo, para que su contenido cuente en la de la petición. */
export const huellaDeArchivo = (contenido: Buffer): string =>
  sha256Hex(contenido);

function fechaISO(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

export interface DatosHuellaPago {
  contratoId: string;
  monto_centavos: number;
  fecha_reportada: Date;
  periodo?: Date | null;
  comprobante: Buffer | null;
  medio?: MedioPago;
  entregado_por?: string;
  recibido_por?: string;
  concepto?: ConceptoPago;
  cobro_arreglo_id?: string;
  cuota_id?: string;
}

export interface DatosHuellaSolicitud {
  unidadId: string;
  descripcion: string;
  urgencia: string;
  adjunto?: Buffer | null;
}

/** SHA-256 hex de un JSON canónico (campos en orden fijo) de un pago. */
export function calcularHuellaPago(datos: DatosHuellaPago): string {
  const canonico = JSON.stringify({
    contratoId: datos.contratoId,
    monto_centavos: datos.monto_centavos,
    fecha_reportada: fechaISO(datos.fecha_reportada),
    periodo: datos.periodo ? fechaISO(datos.periodo) : null,
    comprobante: datos.comprobante ? sha256Hex(datos.comprobante) : null,
    // JSON.stringify omite lo que no llegó: la huella de un reporte sin estos campos es la misma de siempre.
    medio: datos.medio,
    entregado_por: datos.entregado_por,
    recibido_por: datos.recibido_por,
    concepto: datos.concepto === 'CANON' ? undefined : datos.concepto,
    cobro_arreglo_id: datos.cobro_arreglo_id,
    cuota_id: datos.cuota_id,
  });
  return sha256Hex(canonico);
}

/** SHA-256 hex de un JSON canónico (campos en orden fijo) de una solicitud. */
export function calcularHuellaSolicitud(datos: DatosHuellaSolicitud): string {
  const canonico = JSON.stringify({
    unidadId: datos.unidadId,
    descripcion: datos.descripcion,
    urgencia: datos.urgencia,
    adjunto: datos.adjunto ? sha256Hex(datos.adjunto) : null,
  });
  return sha256Hex(canonico);
}

/** SHA-256 hex de un cuerpo ya validado, para los endpoints que solo reciben JSON. */
export function calcularHuellaDeCuerpo(cuerpo: object): string {
  return sha256Hex(JSON.stringify(cuerpo));
}
