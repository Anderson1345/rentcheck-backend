import {
  compararLectura,
  type LecturaComprobante,
  type MedioComprobante,
  validarLectura,
} from '../../lectura-comprobante';

export type SemaforoLectura = 'VERDE' | 'AMARILLO' | 'ROJO' | 'SIN_LECTURA';
export type CoincidenciaLectura = 'IGUAL' | 'DIFIERE' | 'SIN_DATO';

export interface LecturaDelComprobante {
  monto_centavos: number | null;
  /** `AAAA-MM-DD` (America/Bogota). */
  fecha: string | null;
  medio: MedioComprobante | null;
  numero_aprobacion: string | null;
  referencia: string | null;
  /** true si al menos el monto o la fecha vienen con valor. */
  legible: boolean;
}

export interface EsperadoDelPeriodo {
  /** Primer día del mes que cubre (`AAAA-MM-DD`). */
  periodo: string;
  /** Saldo pendiente del período (canon vigente menos lo ya aprobado). */
  monto_centavos: number;
  /** REF-XXXXX-XXXXX del período. */
  referencia: string;
  /** Siempre null: la fecha leída solo se compara con la reportada. */
  fecha: null;
}

export interface ReportadoPorLaPersona {
  monto_centavos: number | null;
  /** `AAAA-MM-DD`. */
  fecha: string | null;
}

export interface RespuestaLecturaComprobante {
  lectura: LecturaDelComprobante;
  esperado: EsperadoDelPeriodo;
  reportado: ReportadoPorLaPersona | null;
  comparacion: {
    monto: CoincidenciaLectura;
    fecha: CoincidenciaLectura;
    referencia: CoincidenciaLectura;
  } | null;
  semaforo: SemaforoLectura;
  motivos: string[];
  desde_cache: boolean;
}

const LECTURA_VACIA: LecturaDelComprobante = {
  monto_centavos: null,
  fecha: null,
  medio: null,
  numero_aprobacion: null,
  referencia: null,
  legible: false,
};

const MENSAJE_SIN_DATOS =
  'No se pudo leer ningún dato del comprobante; continúa con el reporte manual.';

function lecturaConLegible(lectura: LecturaComprobante): LecturaDelComprobante {
  return {
    ...lectura,
    legible: lectura.monto_centavos !== null || lectura.fecha !== null,
  };
}

/** Un dato útil: algo que se pueda comparar o mostrar. El medio solo no lo es. */
function traeDatoUtil(lectura: LecturaComprobante): boolean {
  return (
    lectura.monto_centavos !== null ||
    lectura.fecha !== null ||
    lectura.numero_aprobacion !== null ||
    lectura.referencia !== null
  );
}

function motivosDe(comparacion: {
  monto: CoincidenciaLectura;
  fecha: CoincidenciaLectura;
  referencia: CoincidenciaLectura;
}): string[] {
  const motivos: string[] = [];
  for (const [campo, estado] of [
    ['MONTO', comparacion.monto],
    ['FECHA', comparacion.fecha],
    ['REFERENCIA', comparacion.referencia],
  ] as const) {
    if (estado === 'DIFIERE') motivos.push(`${campo}_NO_COINCIDE`);
    if (estado === 'SIN_DATO') motivos.push(`${campo}_SIN_DATO`);
  }
  return motivos;
}

/**
 * Convierte lo que devolvió el modelo en la respuesta del endpoint. La IA solo transcribe: la validación
 * (`validarLectura`) y la comparación (`compararLectura`) son las piezas puras del carril B, y el
 * semáforo es informativo (nada se aprueba ni se rechaza aquí). Función pura.
 *
 * - `validarLectura` con `ok:false` (el modelo respondió, pero no se pudo usar): lectura vacía, semáforo
 *   SIN_LECTURA y los errores como motivos; nunca un error HTTP.
 * - Sin ningún dato útil: también SIN_LECTURA.
 * - La fecha reportada llega ya como texto `AAAA-MM-DD`: pasarla como `Date` (medianoche UTC) la haría
 *   caer en el día anterior al convertirla a la hora de Bogotá.
 */
export function armarRespuestaLectura(entrada: {
  crudo: unknown;
  reportado: ReportadoPorLaPersona | null;
  esperado: EsperadoDelPeriodo;
  desdeCache: boolean;
}): RespuestaLecturaComprobante {
  const { crudo, reportado, esperado, desdeCache } = entrada;
  const validada = validarLectura(crudo);

  if (!validada.ok) {
    return {
      lectura: LECTURA_VACIA,
      esperado,
      reportado,
      comparacion: null,
      semaforo: 'SIN_LECTURA',
      motivos: validada.errores,
      desde_cache: desdeCache,
    };
  }

  const lectura = validada.lectura;
  if (!traeDatoUtil(lectura)) {
    return {
      lectura: lecturaConLegible(lectura),
      esperado,
      reportado,
      comparacion: null,
      semaforo: 'SIN_LECTURA',
      motivos: [MENSAJE_SIN_DATOS],
      desde_cache: desdeCache,
    };
  }

  const resultado = compararLectura(
    lectura,
    {
      monto_centavos: reportado?.monto_centavos ?? null,
      fecha: reportado?.fecha ?? null,
      referencia: null,
    },
    {
      monto_centavos: esperado.monto_centavos,
      fecha: null,
      referencia: esperado.referencia,
    },
  );
  const comparacion = {
    monto: resultado.monto,
    fecha: resultado.fecha,
    referencia: resultado.referencia,
  };
  return {
    lectura: lecturaConLegible(lectura),
    esperado,
    reportado,
    comparacion,
    semaforo: resultado.semaforo,
    motivos: motivosDe(comparacion),
    desde_cache: desdeCache,
  };
}
