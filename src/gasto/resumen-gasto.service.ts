import { Injectable, StreamableFile } from '@nestjs/common';
import { EstadoSolicitudMantenimiento } from '@prisma/client';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { PrismaService } from '../prisma/prisma.service';
import { armarResumen, type DatosDelAnio } from './armar-resumen';
import type { ResumenGastosDto } from './dto/resumen.dto';
import { leerArreglos, resueltosEntre } from './leer-arreglos';
import { leerRecibido } from './leer-recibido';
import { diaDelAnio, rangoDelAnio } from './rango-del-anio';
import { csvDelAnio } from './resumen-csv';
import { pdfDelAnio } from './resumen-pdf';

/** El año de quien arrienda: lo recibido, lo gastado y lo que quedó (BK4 J2). Solo lee y no guarda nada. */
@Injectable()
export class ResumenGastoService {
  constructor(private readonly prisma: PrismaService) {}

  async ver(arrendadorId: string, anio?: number): Promise<ResumenGastosDto> {
    return armarResumen(await this.leer(arrendadorId, anio));
  }

  async pdf(arrendadorId: string, anio?: number): Promise<StreamableFile> {
    const datos = await this.leer(arrendadorId, anio);
    return new StreamableFile(
      pdfDelAnio(datos),
      archivo(datos, 'application/pdf', 'pdf'),
    );
  }

  async csv(arrendadorId: string, anio?: number): Promise<StreamableFile> {
    const datos = await this.leer(arrendadorId, anio);
    return new StreamableFile(
      Buffer.from(csvDelAnio(datos)),
      archivo(datos, 'text/csv; charset=utf-8', 'csv'),
    );
  }

  /** Un número fijo de consultas, sin importar cuántos pagos, gastos o arreglos haya. */
  private async leer(
    arrendador_id: string,
    anio?: number,
  ): Promise<DatosDelAnio> {
    const hoy = hoyEnBogota();
    const rango = rangoDelAnio(anio ?? hoy.getUTCFullYear(), hoy);
    const { desde, hasta } = rango;
    const [inmuebles, recibido, gastos, arreglos, arreglos_sin_fecha] =
      await Promise.all([
        this.prisma.inmueble.findMany({
          where: { arrendador_id },
          orderBy: [{ direccion: 'asc' }, { id: 'asc' }],
          select: { id: true, direccion: true },
        }),
        leerRecibido(this.prisma, arrendador_id, rango),
        this.prisma.gasto.findMany({
          where: {
            arrendador_id,
            anulado_en: null,
            dia: { gte: desde, lte: hasta },
          },
          orderBy: [{ dia: 'asc' }, { id: 'asc' }],
          select: {
            inmueble_id: true,
            unidad: { select: { nombre: true } },
            categoria: true,
            en_que: true,
            valor_centavos: true,
            dia: true,
          },
        }),
        leerArreglos(
          this.prisma,
          arrendador_id,
          resueltosEntre(desde, diaDelAnio(desde.getUTCFullYear() + 1, 0, 1)),
        ),
        this.prisma.solicitudMantenimiento.count({
          where: {
            arrendador_id,
            estado: EstadoSolicitudMantenimiento.RESUELTO,
            resuelta_en: null,
            costo_centavos: { gt: 0 },
          },
        }),
      ]);
    return {
      rango,
      inmuebles,
      recibido,
      gastos: gastos.map(({ unidad, ...g }) => ({
        ...g,
        unidad: unidad?.nombre ?? null,
      })),
      arreglos,
      arreglos_sin_fecha,
    };
  }
}

const archivo = ({ rango }: DatosDelAnio, type: string, extension: string) => ({
  type,
  disposition: `attachment; filename="gastos-${rango.desde.getUTCFullYear()}.${extension}"`,
});
