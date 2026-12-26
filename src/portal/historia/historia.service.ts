import { Injectable } from '@nestjs/common';
import { SELECT_LUGAR } from '../../anuncio/visibilidad';
import { PrismaService } from '../../prisma/prisma.service';
import { exigirQueSeVea } from '../exigir-que-se-vea';
import {
  armarHistoria,
  RESUELTOS,
  SELECT_ARREGLO,
  SELECT_ARRIENDO,
  SELECT_FECHAS_DE_ARREGLO,
  TERMINADOS,
} from './armar-historia';
import type { HistoriaDelLugarDto } from './dto';

/** Lo que RentCheck sabe de un lugar que se arrienda (BK3 H6). Solo lee. */
@Injectable()
export class HistoriaService {
  constructor(private readonly prisma: PrismaService) {}

  async delAnuncio(codigo: string): Promise<HistoriaDelLugarDto> {
    const { unidad, arrendador, arrendador_id } = exigirQueSeVea(
      await this.prisma.anuncio.findUnique({
        where: { codigo },
        select: {
          estado: true,
          confirmado_en: true,
          oculto_en: true,
          motivo_cierre: true,
          arrendador_id: true,
          arrendador: { select: { correo_verificado_en: true } },
          unidad: { select: SELECT_LUGAR },
        },
      }),
      new Date(),
    );
    const deAhi = { unidad_id: unidad.id };
    const [arriendos, arreglos, susArriendos, susArreglos] = await Promise.all([
      this.prisma.contrato.findMany({
        where: { ...deAhi, ...TERMINADOS },
        select: SELECT_ARRIENDO,
      }),
      this.prisma.solicitudMantenimiento.findMany({
        where: { ...deAhi, ...RESUELTOS },
        select: SELECT_ARREGLO,
      }),
      this.prisma.contrato.findMany({
        where: { arrendador_id, ...TERMINADOS },
        select: SELECT_ARRIENDO,
      }),
      this.prisma.solicitudMantenimiento.findMany({
        where: { arrendador_id, ...RESUELTOS },
        select: SELECT_FECHAS_DE_ARREGLO,
      }),
    ]);
    return armarHistoria(
      { arriendos, arreglos },
      {
        correo_verificado_en: arrendador.correo_verificado_en,
        arriendos: susArriendos,
        arreglos: susArreglos,
      },
    );
  }
}
