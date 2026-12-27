import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EstadoReporteAnuncio } from '@prisma/client';
import { bloquearAnuncio } from '../anuncio/bloquear-anuncio';
import type { RevisionDelAnuncioDto } from '../anuncio/dto/anuncio-propio.dto';
import { codigoDeAnuncio } from '../anuncio/publico/codigo-de-anuncio';
import { PrismaService } from '../prisma/prisma.service';
import type { ReportarAnuncioDto, ReporteHechoDto } from './dto/reporte.dto';
import { ocultarSiHaceFalta } from './ocultar';

const anuncioNoEsta = () => new NotFoundException('Anuncio no encontrado');

/** El anuncio de un código que escribió alguien, esté como esté. */
export async function anuncioPorCodigo(
  prisma: PrismaService,
  texto: string,
): Promise<{ id: string; arrendador_id: string }> {
  const codigo = codigoDeAnuncio(texto);
  const anuncio =
    codigo &&
    (await prisma.anuncio.findUnique({
      where: { codigo },
      select: { id: true, arrendador_id: true },
    }));
  if (!anuncio) throw anuncioNoEsta();
  return anuncio;
}

/** Reportar un anuncio y contar la versión de quien lo publicó (BK3 H3). */
@Injectable()
export class ReporteService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Uno por persona y anuncio. Repetirlo mientras no se ha revisado corrige el que ya hizo. Uno ya cerrado también se puede
   * reportar: quien pidió plata pudo quitarlo después.
   */
  async reportar(
    codigo: string,
    inquilinoId: string,
    { motivo, texto }: ReportarAnuncioDto,
  ): Promise<{ valor: ReporteHechoDto; nuevo: boolean }> {
    const anuncio = await anuncioPorCodigo(this.prisma, codigo);
    const quienYCual = { anuncio_id: anuncio.id, inquilino_id: inquilinoId };
    return this.prisma.$transaction(async (tx) => {
      // La cuenta antes que el anuncio, como quien pregunta. Si se está cerrando, no queda nada escrito.
      const [yo] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
        SELECT baja_en FROM "Inquilino" WHERE id = ${inquilinoId}::uuid FOR KEY SHARE`;
      if (yo?.baja_en !== null) throw anuncioNoEsta();
      if (!(await bloquearAnuncio(tx, anuncio.id))) throw anuncioNoEsta();
      const conversacion = await tx.conversacion.findUnique({
        where: { anuncio_id_inquilino_id: quienYCual },
        select: { id: true },
      });
      const { count: nuevos } = await tx.reporteAnuncio.createMany({
        data: [
          { ...quienYCual, conversacion_id: conversacion?.id, motivo, texto },
        ],
        skipDuplicates: true,
      });
      if (nuevos === 0) {
        const { count: corregidos } = await tx.reporteAnuncio.updateMany({
          where: { ...quienYCual, estado: EstadoReporteAnuncio.POR_REVISAR },
          data: { motivo, texto },
        });
        if (corregidos === 0) {
          throw new ConflictException({
            codigo: 'REPORTE_YA_REVISADO',
            mensaje: 'Ya reportaste este anuncio y ya lo revisamos.',
          });
        }
      }
      await ocultarSiHaceFalta(tx, anuncio.id);
      const valor = await tx.reporteAnuncio.findUniqueOrThrow({
        where: { inquilino_id_anuncio_id: quienYCual },
        select: { motivo: true, texto: true, creado_en: true },
      });
      return { valor, nuevo: nuevos > 0 };
    });
  }

  /** Una sola vez por revisión: la condición va en la escritura y un doble toque no la cambia. */
  async explicar(
    id: string,
    arrendadorId: string,
    explicacion: string,
  ): Promise<RevisionDelAnuncioDto> {
    const { count } = await this.prisma.anuncio.updateMany({
      where: {
        id,
        arrendador_id: arrendadorId,
        cerrado_en: null,
        oculto_en: { not: null },
        explicado_en: null,
      },
      data: { explicacion, explicado_en: new Date() },
    });
    const anuncio = await this.prisma.anuncio.findFirst({
      where: { id, arrendador_id: arrendadorId },
      select: { cerrado_en: true, oculto_en: true },
    });
    if (!anuncio) throw anuncioNoEsta();
    if (count > 0) {
      return {
        desde: anuncio.oculto_en ?? new Date(),
        explicacion,
        puede_explicar: false,
      };
    }
    if (anuncio.cerrado_en !== null) {
      throw new ConflictException({
        codigo: 'ANUNCIO_CERRADO',
        mensaje: 'Este anuncio ya se cerró.',
      });
    }
    throw new ConflictException(
      anuncio.oculto_en === null
        ? {
            codigo: 'ANUNCIO_SIN_REVISION',
            mensaje: 'Este anuncio no está en revisión.',
          }
        : {
            codigo: 'EXPLICACION_YA_ENVIADA',
            mensaje:
              'Ya nos contaste tu versión. Te avisamos cuando terminemos de revisar.',
          },
    );
  }
}
