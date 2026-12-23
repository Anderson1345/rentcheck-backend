import type {
  TipoPlantillaContrato,
  UrgenciaMantenimiento,
} from '@prisma/client';

// Borradores (IA2-B2): una propuesta en la respuesta. El servidor no guarda ni ejecuta nada; la persona la confirma
// en la app con los endpoints de siempre.

export const FALTANTES_CONTRATO = [
  'UNIDAD',
  'INQUILINO_NOMBRE',
  'CANON',
  'DIA_PAGO',
  'FORMA_PAGO',
  'FECHA_INICIO',
  'FECHA_FIN',
  'INQUILINO_CEDULA',
  'INQUILINO_TELEFONO',
  'DATOS_RECAUDO',
] as const;
export type FaltanteContrato = (typeof FALTANTES_CONTRATO)[number];

export const AVISOS_CONTRATO = [
  'SUPERA_TOPE',
  'SIN_AVALUO',
  'UNIDAD_OCUPADA',
  'FECHAS_CHOCAN',
  'FECHA_FIN_PASADA',
  'FECHAS_CONTRADICTORIAS',
] as const;

export interface AvisoContrato {
  codigo: (typeof AVISOS_CONTRATO)[number];
  mensaje: string;
  tope_centavos?: number;
  /** "AAAA-MM-DD": primer día en que la unidad queda libre. */
  desde?: string;
}

export interface OpcionUnidad {
  inmueble_id: string;
  unidad_id: string;
  unidad: string;
  direccion: string;
  libre: boolean;
}

export interface DatosContrato {
  inmueble_id: string | null;
  unidad_id: string | null;
  unidad: string | null;
  direccion: string | null;
  plantilla: TipoPlantillaContrato | null;
  inquilino_nombre: string | null;
  canon_centavos: number | null;
  dia_pago: number | null;
  forma_pago: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  duracion_meses: number | null;
}

export interface BorradorContrato {
  tipo: 'CONTRATO';
  datos: DatosContrato;
  primer_cobro: {
    periodo: string;
    fecha_limite: string;
    monto_centavos: number;
  } | null;
  faltantes: FaltanteContrato[];
  opciones_unidad: OpcionUnidad[];
  avisos: AvisoContrato[];
}

export interface CobroPropuesto {
  contrato_id: string;
  /** Copia del nombre que guarda el contrato; null si está vacío. */
  inquilino: string | null;
  unidad: string;
  saldo_centavos: number;
  periodos: number;
  dias_mora: number;
  /** "AAAA-MM-DD": primer día del mes. */
  periodo_mas_antiguo: string;
}

/** Sin teléfono ni mensaje: los pone la app con sus reglas de horario y frecuencia (Ley 2300 de 2023). */
export interface BorradorCobros {
  tipo: 'COBROS';
  contratos: CobroPropuesto[];
  /** De todos, también los omitidos. */
  total_centavos: number;
  omitidos: number;
}

export interface OpcionContrato {
  contrato_id: string;
  unidad_id: string;
  unidad: string;
  direccion: string;
}

export interface BorradorArreglo {
  tipo: 'ARREGLO';
  contrato_id: string | null;
  unidad_id: string | null;
  unidad: string | null;
  descripcion: string;
  urgencia: UrgenciaMantenimiento;
  opciones_contrato: OpcionContrato[];
  emergencia: boolean;
}

export type Borrador = BorradorContrato | BorradorCobros | BorradorArreglo;
