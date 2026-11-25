export const MEDIOS_COMPROBANTE = [
  'NEQUI',
  'DAVIPLATA',
  'BREB',
  'PSE',
  'BANCOLOMBIA',
  'TRANSFERENCIA_OTRO',
  'CONSIGNACION',
  'DESCONOCIDO',
] as const;

export type MedioComprobante = (typeof MEDIOS_COMPROBANTE)[number];

export interface LecturaComprobante {
  monto_centavos: number | null;
  fecha: string | null;
  medio: MedioComprobante | null;
  numero_aprobacion: string | null;
  referencia: string | null;
}

export type EstadoCoincidencia = 'IGUAL' | 'DIFIERE' | 'SIN_DATO';

export interface DatosComparacionComprobante {
  monto_centavos: number | null;
  fecha: string | Date | null;
  referencia: string | null;
}

export interface ResultadoComparacionLectura {
  monto: EstadoCoincidencia;
  fecha: EstadoCoincidencia;
  referencia: EstadoCoincidencia;
  semaforo: 'ROJO' | 'AMARILLO' | 'VERDE';
}
