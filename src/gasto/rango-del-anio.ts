import { BadRequestException } from '@nestjs/common';

/** Días de negocio (medianoche UTC). `hasta` es hoy en el año en curso y el 31 de diciembre en uno pasado. */
export interface RangoDelAnio {
  desde: Date;
  hasta: Date;
}

export const diaDelAnio = (anio: number, mes: number, dia: number): Date =>
  new Date(Date.UTC(anio, mes, dia));

export function rangoDelAnio(anio: number, hoy: Date): RangoDelAnio {
  if (anio > hoy.getUTCFullYear()) {
    throw new BadRequestException({
      codigo: 'ANIO_FUTURO',
      mensaje: 'Ese año todavía no ha llegado.',
    });
  }
  const fin = diaDelAnio(anio, 11, 31);
  return { desde: diaDelAnio(anio, 0, 1), hasta: fin < hoy ? fin : hoy };
}
