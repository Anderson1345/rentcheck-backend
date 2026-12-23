import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { PrismaService } from '../prisma/prisma.service';
import { TopeCanonService } from '../tope-canon/tope-canon.service';
import {
  areaPositiva,
  elegirComparablesPropios,
  filtroEstadoComparable,
  SELECT_CONTRATO_COMPARABLE,
} from './comparables-propios';
import type { PrecioSugeridoRespuestaDto } from './dto/precio-sugerido-respuesta.dto';
import { ErrorMontoEstimado, estimarCanon } from './estimar-canon';
import { explicarEstimacion } from './explicar-estimacion';
import {
  caracteristicasVacias,
  PrecioSugeridoService,
} from './precio-sugerido.service';
import type {
  Comparable,
  EntradaEstimacion,
  ResultadoEstimacion,
} from './tipos';

export interface SolicitudPrecio {
  descripcion?: string | null;
  comparables?:
    readonly { canon_centavos: number; area_m2?: number | null }[] | null;
}

function estimar(entrada: EntradaEstimacion): ResultadoEstimacion {
  try {
    return estimarCanon(entrada);
  } catch (error) {
    if (!(error instanceof ErrorMontoEstimado)) throw error;
    throw new BadRequestException({
      codigo: 'COMPARABLES_FUERA_DE_RANGO',
      mensaje:
        'Con esos datos no se puede calcular un canon. Revisa el valor y el área de cada comparable y el área de la unidad.',
    });
  }
}

/** Precio sugerido de una unidad del arrendador del token. Solo lee: no guarda la estimación. */
@Injectable()
export class EstimacionUnidadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly topeCanon: TopeCanonService,
    private readonly precioSugerido: PrecioSugeridoService,
  ) {}

  async estimarUnidad(
    arrendadorId: string,
    unidadId: string,
    solicitud: SolicitudPrecio,
    ahora: Date = new Date(),
  ): Promise<PrecioSugeridoRespuestaDto> {
    const unidad = await this.prisma.unidad.findFirst({
      where: { id: unidadId, inmueble: { arrendador_id: arrendadorId } },
      select: {
        id: true,
        tipo: true,
        uso_permitido: true,
        metros_cuadrados: true,
        inmueble: { select: { ciudad: true } },
      },
    });
    if (!unidad) throw new NotFoundException('Unidad no encontrada');

    const hoy = hoyEnBogota(ahora);
    const [tope, contratos] = await Promise.all([
      this.topeCanon.obtenerTopeUnidad(arrendadorId, unidadId, ahora),
      this.prisma.contrato.findMany({
        where: {
          arrendador_id: arrendadorId,
          unidad: {
            tipo: unidad.tipo,
            uso_permitido: unidad.uso_permitido,
            inmueble: { arrendador_id: arrendadorId },
          },
          ...filtroEstadoComparable(hoy),
        },
        select: SELECT_CONTRATO_COMPARABLE,
      }),
    ]);

    const propios = elegirComparablesPropios(
      contratos,
      { id: unidad.id, ciudad: unidad.inmueble.ciudad },
      hoy,
    );
    const declarados = (solicitud.comparables ?? []).map((c): Comparable => ({
      origen: 'DECLARADO',
      canon_centavos: c.canon_centavos,
      area_m2: c.area_m2 ?? null,
    }));
    const comparables = [...propios, ...declarados];
    const area_m2 = areaPositiva(unidad.metros_cuadrados);
    const entrada = {
      area_m2,
      comparables,
      caracteristicas: caracteristicasVacias(),
      tope,
      anio_actual: hoy.getUTCFullYear(),
    };
    // Datos que no dan un monto se rechazan antes de gastar cuota de IA.
    let resultado = estimar(entrada);
    let usada = false;
    // Sin comparables no hay cifra que ajustar: la descripción no cambiaría nada.
    if (comparables.length > 0 && solicitud.descripcion) {
      const lectura = await this.precioSugerido.extraerCaracteristicas(
        solicitud.descripcion,
        arrendadorId,
      );
      usada = lectura.usada;
      entrada.caracteristicas = lectura.caracteristicas;
      resultado = estimar(entrada);
    }

    return {
      ...resultado,
      explicacion: explicarEstimacion(resultado),
      caracteristicas: entrada.caracteristicas,
      ia: { usada },
      base: {
        area_m2,
        comparables_propios: propios.length,
        comparables_declarados: declarados.length,
      },
    };
  }
}
