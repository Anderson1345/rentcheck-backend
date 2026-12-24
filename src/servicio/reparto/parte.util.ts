import type { EstadoParte, MetodoReparto } from '@prisma/client';

export interface CuentasDeParte {
  valor_centavos: number;
  /** Lo que quien arrienda ya dijo que recibió. */
  entregado_centavos: number;
  /** Lo que quien vive ahí dice que dio y falta confirmar. */
  dicho_centavos: number;
}

/** ÚNICA regla del estado de una parte: sale de sus cuentas, así un cambio de reparto no pierde lo entregado. */
export function estadoDeParte(
  { valor_centavos, entregado_centavos, dicho_centavos }: CuentasDeParte,
  enReclamo: boolean,
): EstadoParte {
  if (enReclamo) return 'EN_RECLAMO';
  if (dicho_centavos > 0) return 'DICE_QUE_DIO';
  return entregado_centavos >= valor_centavos ? 'RECIBIDA' : 'POR_DAR';
}

/** Las partes de un reparto anterior conservan su estado, pero solo vale la última versión. */
export const esDelUltimoReparto = ({
  reparto: { version, factura },
}: {
  reparto: { version: number; factura: { repartos: { version: number }[] } };
}): boolean => factura.repartos.every((r) => r.version <= version);

/** En PORCENTAJE el peso se guarda en centésimas de punto: 33,33 % son 3333. */
export const CENTESIMAS = 100;
export const PORCENTAJE_COMPLETO = 100 * CENTESIMAS;

export function pesoParaGuardar(metodo: MetodoReparto, peso?: number): number {
  if (metodo === 'PARTES_IGUALES') return 1;
  return metodo === 'PORCENTAJE'
    ? Math.round((peso ?? 0) * CENTESIMAS)
    : (peso ?? 0);
}

export function pesoParaMostrar(metodo: MetodoReparto, peso: number): number {
  return metodo === 'PORCENTAJE' ? peso / CENTESIMAS : peso;
}

/** Va de último en los empates, después de cualquier unidad (sus claves son uuid). */
export const CLAVE_ARRENDADOR = 'z';

export interface Participante {
  clave: string;
  /** `null`: es quien arrienda. */
  contrato_id: string | null;
  unidad: string | null;
  peso: number;
}

/**
 * Una unidad sin arriendo ese mes (BK1-C): lo suyo lo asume quien arrienda, para que las demás no paguen de más. Por
 * personas no hay nada que asumir: ahí no vive nadie.
 */
export function asumeQuienArrienda(
  metodo: MetodoReparto,
  peso: number,
): boolean {
  return metodo !== 'PERSONAS' && peso > 0;
}

/** Suma a quien arrienda el peso de las unidades vacías; si no participaba, entra con ese peso. */
export function conLoAsumido(
  participan: readonly Participante[],
  asumido: number,
): Participante[] {
  if (asumido === 0) return [...participan];
  const propio = participan.find((p) => p.contrato_id === null);
  return [
    ...participan.filter((p) => p !== propio),
    {
      clave: CLAVE_ARRENDADOR,
      contrato_id: null,
      unidad: null,
      peso: (propio?.peso ?? 0) + asumido,
    },
  ];
}

export interface ContratoDelMes {
  id: string;
  fecha_inicio: Date;
  fin: Date;
}

/** Si en el mes hubo dos arriendos en la misma unidad, participa el que tuvo más días; a igual número, el primero. */
export function contratoDelMes<C extends ContratoDelMes>(
  contratos: C[],
  mes: Date,
): C | null {
  const finMes = Date.UTC(mes.getUTCFullYear(), mes.getUTCMonth() + 1, 0);
  const dias = (c: C) =>
    Math.min(c.fin.getTime(), finMes) -
    Math.max(c.fecha_inicio.getTime(), mes.getTime());
  return (
    contratos
      .filter((c) => dias(c) >= 0)
      .sort(
        (a, b) =>
          dias(b) - dias(a) ||
          a.fecha_inicio.getTime() - b.fecha_inicio.getTime(),
      )
      .at(0) ?? null
  );
}
