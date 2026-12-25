import type {
  EstadoParte,
  EstadoPago,
  ModoServicio,
  RolSolicitante,
  TipoServicio,
} from '@prisma/client';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';
import { aPagarDelMes } from '../common/valor-del-mes.util';

export const ESTADOS_AL_DIA = [
  'PAGADO',
  'POR_CONFIRMAR',
  'FALTA',
  'SIN_RECIBO',
  'NO_LE_TOCA',
] as const;
/** SIN_RECIBO: nadie ha subido nada, así que no se afirma que deba. */
export type EstadoAlDia = (typeof ESTADOS_AL_DIA)[number];

/** En este orden salen siempre en las respuestas. */
export const SERVICIOS: readonly TipoServicio[] = [
  'AGUA',
  'LUZ',
  'GAS',
  'INTERNET',
  'ADMINISTRACION',
];

export interface FilaServicio {
  servicio: TipoServicio;
  modo: ModoServicio;
  numero_cuenta: string | null;
  vigente_desde: Date;
  creado_en: Date;
}

/** Quién paga un servicio en un mes: la fila más nueva que ya rige. `null` si nadie lo ha dicho para ese mes. */
export function filaEnMes<F extends FilaServicio>(
  filas: F[],
  servicio: TipoServicio,
  mes: Date,
): F | null {
  return filas
    .filter(
      (f) =>
        f.servicio === servicio && f.vigente_desde.getTime() <= mes.getTime(),
    )
    .reduce<F | null>((mejor, f) => {
      if (!mejor) return f;
      const porMes = f.vigente_desde.getTime() - mejor.vigente_desde.getTime();
      const orden = porMes || f.creado_en.getTime() - mejor.creado_en.getTime();
      return orden > 0 ? f : mejor;
    }, null);
}

export interface PagoDeFactura {
  pagada_en: Date | null;
  comprobante_ruta: string | null;
  pago_confirmado_en: Date | null;
}

/** Lo que dice quien vive ahí, sin comprobante, queda por confirmar. */
export function estadoDeFactura(factura: PagoDeFactura) {
  if (!factura.pagada_en) return 'FALTA';
  return factura.comprobante_ruta || factura.pago_confirmado_en
    ? 'PAGADO'
    : 'POR_CONFIRMAR';
}

/** Lo que está en reclamo o solo lo dice quien vive ahí queda por confirmar. */
export function estadoDeParteAlDia(estado: EstadoParte) {
  if (estado === 'RECIBIDA') return 'PAGADO';
  return estado === 'POR_DAR' ? 'FALTA' : 'POR_CONFIRMAR';
}

/** El estado de varias cosas juntas es el de la menos resuelta. */
export function menosResuelto(
  estados: ('PAGADO' | 'POR_CONFIRMAR' | 'FALTA')[],
): EstadoAlDia {
  if (estados.length === 0) return 'SIN_RECIBO';
  if (estados.includes('FALTA')) return 'FALTA';
  return estados.includes('POR_CONFIRMAR') ? 'POR_CONFIRMAR' : 'PAGADO';
}

export interface PagoDelArriendo {
  estado: EstadoPago;
  monto_centavos: number;
  registrado_por: RolSolicitante;
  comprobante_ruta: string | null;
  en_desacuerdo: boolean;
}

export interface ArriendoAlDia {
  estado: EstadoAlDia;
  valor_centavos: number | null;
  /** Lo aprobado y sin desacuerdo abierto. */
  pagado_centavos: number;
  vence: Date | null;
  dicho_por: RolSolicitante | null;
  con_comprobante: boolean;
  /** Solo si el mes se paga en las cuotas de un acuerdo vigente. */
  en_acuerdo?: true;
}

/**
 * El arriendo de un mes en el tablero. No cambia la cuenta: aquí un pago en desacuerdo se muestra por confirmar, aunque
 * en el estado de cuenta siga sumando hasta que se anule.
 */
export function arriendoAlDia(
  periodo: Pick<
    PeriodoEstadoCuenta,
    'canon_vigente_centavos' | 'descuento_centavos' | 'fecha_limite' | 'acuerdo'
  > | null,
  pagos: PagoDelArriendo[],
  /** Lo que las cuotas de un acuerdo le abonaron a este mes (BK2 G5). */
  por_cuotas_centavos = 0,
): ArriendoAlDia {
  if (!periodo) {
    return {
      estado: 'NO_LE_TOCA',
      valor_centavos: null,
      pagado_centavos: 0,
      vence: null,
      dicho_por: null,
      con_comprobante: false,
    };
  }
  const firmes = pagos.filter(
    (p) => p.estado === 'APROBADO' && !p.en_desacuerdo,
  );
  const dudosos = pagos.filter(
    (p) =>
      p.estado === 'PENDIENTE' || (p.estado === 'APROBADO' && p.en_desacuerdo),
  );
  const pagado = firmes.reduce(
    (suma, p) => suma + p.monto_centavos,
    por_cuotas_centavos,
  );
  const valor_centavos = aPagarDelMes(periodo);
  const completo = pagado >= valor_centavos;
  const mostrados = completo || dudosos.length === 0 ? firmes : dudosos;
  return {
    estado: completo
      ? 'PAGADO'
      : dudosos.length > 0
        ? 'POR_CONFIRMAR'
        : 'FALTA',
    valor_centavos,
    pagado_centavos: pagado,
    vence: periodo.fecha_limite,
    dicho_por: mostrados.at(-1)?.registrado_por ?? null,
    con_comprobante: mostrados.some((p) => p.comprobante_ruta !== null),
    ...(periodo.acuerdo ? { en_acuerdo: true } : {}),
  };
}

/** Los números de cuenta y de factura se comparan sin espacios, guiones ni mayúsculas. */
export function normalizarNumero(valor: string): string {
  return valor.replace(/[\s.-]/g, '').toUpperCase();
}

const FORMATO_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `AAAA-MM` → el día 1 de ese mes. `null` si no tiene esa forma. */
export function mesDeTexto(texto: string): Date | null {
  return FORMATO_MES.test(texto) ? new Date(`${texto}-01T00:00:00Z`) : null;
}

export function textoDelMes(fecha: Date): string {
  return fecha.toISOString().slice(0, 7);
}

export function primerDiaDe(fecha: Date): Date {
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), 1));
}
