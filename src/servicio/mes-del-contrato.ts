import { BadRequestException } from '@nestjs/common';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  DatosFechaFinContrato,
  fechaFinParaEstadoCuenta,
} from '../common/terminacion.util';
import { mesDeTexto, primerDiaDe } from './al-dia.util';

export interface FechasDelContrato extends DatosFechaFinContrato {
  fecha_inicio: Date;
  cuentas_desde: Date | null;
}

/** El primer y el último mes que el contrato lleva en RentCheck, sin pasar del actual. */
export function mesesDelContrato(contrato: FechasDelContrato) {
  const inicio = primerDiaDe(contrato.fecha_inicio);
  const primero =
    contrato.cuentas_desde && contrato.cuentas_desde > inicio
      ? primerDiaDe(contrato.cuentas_desde)
      : inicio;
  const fin = primerDiaDe(fechaFinParaEstadoCuenta(contrato));
  const actual = primerDiaDe(hoyEnBogota());
  return { primero, ultimo: fin < actual ? fin : actual };
}

export function exigirMesNoFuturo(mes: Date): void {
  if (mes > primerDiaDe(hoyEnBogota())) {
    throw new BadRequestException({
      codigo: 'MES_FUTURO',
      mensaje: 'Ese mes todavía no ha llegado.',
    });
  }
}

/**
 * El mes que se pide, si es de este contrato: así nadie ve ni sube nada de quien vivió ahí antes o después. Sin `texto`,
 * el último que tiene.
 */
export function mesDelContrato(
  contrato: FechasDelContrato,
  texto: string | undefined,
): Date {
  const { primero, ultimo } = mesesDelContrato(contrato);
  const mes = texto === undefined ? ultimo : mesDeTexto(texto);
  if (mes) exigirMesNoFuturo(mes);
  if (!mes || mes < primero || mes > ultimo) {
    throw new BadRequestException({
      codigo: 'MES_FUERA_DEL_CONTRATO',
      mensaje: 'Ese mes no es de este arriendo.',
    });
  }
  return mes;
}
