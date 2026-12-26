import type { Anuncio } from '@prisma/client';
import { NotFoundException } from '@nestjs/common';
import {
  type EstadoGuardado,
  type Lugar,
  visibilidadDe,
} from '../anuncio/visibilidad';
import { anuncioNoDisponible } from './codigo-anuncio.pipe';
import { YA_SE_ARRENDO, yaSeArrendo } from './ya-no-se-ve';

type LoQueHaceFalta = EstadoGuardado & {
  unidad: Lugar;
} & Pick<Anuncio, 'motivo_cierre'>;

/** ÚNICA respuesta de las rutas de un anuncio cuando no se ve: «Ya se arrendó» o el mismo 404 de uno que no existe. */
export function exigirQueSeVea<Fila extends LoQueHaceFalta>(
  fila: Fila | null,
  ahora: Date,
): Fila {
  if (fila && yaSeArrendo(fila)) {
    throw new NotFoundException({
      codigo: 'ANUNCIO_ARRENDADO',
      mensaje: `${YA_SE_ARRENDO}.`,
    });
  }
  if (!fila || !visibilidadDe(fila, ahora).se_ve) throw anuncioNoDisponible();
  return fila;
}
