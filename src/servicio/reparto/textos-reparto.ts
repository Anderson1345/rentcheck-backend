import type { MetodoReparto, TipoServicio } from '@prisma/client';
import { mesDePeriodo } from '../../alerta/textos-alerta';
import { montoEnPesos } from '../../recibo/formato-recibo';
import { pesoParaMostrar } from './parte.util';

export const NOMBRE_SERVICIO: Record<TipoServicio, string> = {
  AGUA: 'el agua',
  LUZ: 'la luz',
  GAS: 'el gas',
  INTERNET: 'el internet',
  ADMINISTRACION: 'la administración',
};

const factura = (servicio: TipoServicio, mes: Date) =>
  `${NOMBRE_SERVICIO[servicio]} de ${mesDePeriodo(mes)}`;

export const textoParteEnviada = (
  servicio: TipoServicio,
  mes: Date,
  valor: number,
) => `Tu parte de ${factura(servicio, mes)} es ${montoEnPesos(valor)}.`;

export const textoParteCambio = (
  servicio: TipoServicio,
  mes: Date,
  antes: number,
  ahora: number,
) =>
  `Cambió el reparto de ${factura(servicio, mes)}. Tu parte pasó de ${montoEnPesos(antes)} a ${montoEnPesos(ahora)}.`;

export const textoFacturaAnulada = (servicio: TipoServicio, mes: Date) =>
  `Se anuló el recibo de ${factura(servicio, mes)}: tu parte ya no cuenta.`;

export const textoParteDicha = (servicio: TipoServicio, mes: Date) =>
  `De {unidad} dicen que ya dieron su parte de ${factura(servicio, mes)}. Confirma si la recibiste.`;

export const textoParteRecibida = (servicio: TipoServicio, mes: Date) =>
  `Confirmaron que recibieron tu parte de ${factura(servicio, mes)}.`;

export const textoParteNoRecibida = (servicio: TipoServicio, mes: Date) =>
  `Dicen que no han recibido tu parte de ${factura(servicio, mes)}. Revisa y vuelve a responder.`;

export const textoReclamo = (servicio: TipoServicio, mes: Date) =>
  `En {unidad} no están de acuerdo con su parte de ${factura(servicio, mes)}. Mira el motivo.`;

export const textoReclamoResuelto = (
  servicio: TipoServicio,
  mes: Date,
  aceptado: boolean,
) =>
  aceptado
    ? `Se corrigió el reparto de ${factura(servicio, mes)} por lo que contaste.`
    : `Respondieron lo que contaste sobre ${factura(servicio, mes)}: tu parte queda igual. Mira la explicación.`;

/** La cuenta de la parte de quien mira, en palabras. */
export function calculoDeLaParte(
  metodo: MetodoReparto,
  peso: number,
  total: number,
  valorFactura: number,
  valorParte: number,
): string {
  const son = `de ${montoEnPesos(valorFactura)} son ${montoEnPesos(valorParte)}.`;
  if (metodo === 'PARTES_IGUALES') {
    return total === 1 ? `Todo ${son}` : `1 de ${total} partes iguales ${son}`;
  }
  if (metodo === 'PERSONAS') {
    return `${peso} de ${total} ${total === 1 ? 'persona' : 'personas'} ${son}`;
  }
  const numero = (n: number) =>
    pesoParaMostrar(metodo, n).toLocaleString('es-CO');
  // Si una unidad de la regla no participó ese mes, los porcentajes que quedan no suman 100.
  return total === 10_000
    ? `${numero(peso)} % ${son}`
    : `${numero(peso)} de los ${numero(total)} puntos que participan ese mes ${son}`;
}
