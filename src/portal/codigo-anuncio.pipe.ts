import { Injectable, NotFoundException, PipeTransform } from '@nestjs/common';
import { codigoDeAnuncio } from '../anuncio/publico/codigo-de-anuncio';
import { NO_DISPONIBLE } from './ya-no-se-ve';

/** La misma respuesta para uno que no existe, uno que ya no se ve y uno mal escrito. */
export const anuncioNoDisponible = (codigos?: string[]) =>
  new NotFoundException({
    codigo: 'NO_ENCONTRADO',
    mensaje: `${NO_DISPONIBLE}.`,
    ...(codigos ? { detalles: { codigos } } : {}),
  });

/** El código público de un anuncio, en mayúsculas. Uno que no puede existir no llega a la base. */
@Injectable()
export class CodigoDeAnuncioPipe implements PipeTransform<unknown, string> {
  transform(valor: unknown): string {
    const codigo = typeof valor === 'string' ? codigoDeAnuncio(valor) : null;
    if (codigo === null) throw anuncioNoDisponible();
    return codigo;
  }
}
