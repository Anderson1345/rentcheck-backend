import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { anioActualEnBogota } from '../inmueble/avaluo.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  resolverTopeUnidad,
  type RespuestaTopeCanon,
} from './resolver-tope-unidad';

/**
 * Tope legal del canon de una unidad (RP06-A). Solo lectura. La regla (cuándo aplica y cuándo no)
 * vive, documentada, en `resolverTopeUnidad`.
 */
@Injectable()
export class TopeCanonService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Tope de la unidad, que debe ser del arrendador del token (si no, 404, igual que una inexistente).
   * `ahora` solo se inyecta en las pruebas: el año de comparación es el de America/Bogota.
   * `cliente` permite leer con la transacción abierta (aplicar un incremento); por defecto, Prisma.
   */
  async obtenerTopeUnidad(
    arrendadorId: string,
    unidadId: string,
    ahora: Date = new Date(),
    cliente: Pick<Prisma.TransactionClient, 'unidad'> = this.prisma,
  ): Promise<RespuestaTopeCanon> {
    const unidad = await cliente.unidad.findFirst({
      where: { id: unidadId, inmueble: { arrendador_id: arrendadorId } },
      select: {
        tipo: true,
        uso_permitido: true,
        inmueble: {
          select: {
            avaluo_catastral_centavos: true,
            avaluo_anio: true,
            valor_comercial_centavos: true,
            _count: { select: { unidades: true } },
          },
        },
      },
    });
    if (!unidad) {
      throw new NotFoundException('Unidad no encontrada');
    }

    return resolverTopeUnidad(
      {
        tipo: unidad.tipo,
        uso_permitido: unidad.uso_permitido,
        unidades_del_inmueble: unidad.inmueble._count.unidades,
        avaluo_catastral_centavos: unidad.inmueble.avaluo_catastral_centavos,
        avaluo_anio: unidad.inmueble.avaluo_anio,
        valor_comercial_centavos: unidad.inmueble.valor_comercial_centavos,
      },
      anioActualEnBogota(ahora),
    );
  }
}
