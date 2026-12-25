import { Injectable, StreamableFile } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { Quien } from '../servicio/factura-servicio.service';
import { CierreService } from './cierre.service';
import type { GrupoHistoria } from './grupos-historia';
import { type LugarDelPdf, pdfDeCierre, pdfDeHistoria } from './historia-pdf';
import { HistoriaService } from './historia.service';

/** Los PDF de la historia y del cierre: se hacen al pedirlos, salen por flujo y no se guardan. */
@Injectable()
export class DocumentosHistoriaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly historias: HistoriaService,
    private readonly cierres: CierreService,
  ) {}

  async historia(
    quien: Quien,
    contratoId: string,
    grupo?: GrupoHistoria,
  ): Promise<StreamableFile> {
    const entradas = await this.historias.completa(quien, contratoId, grupo);
    return this.archivo(
      pdfDeHistoria(entradas, await this.lugar(contratoId)),
      'historia-del-arriendo.pdf',
    );
  }

  async cierre(
    quien: Quien,
    contratoId: string,
    mes: string,
  ): Promise<StreamableFile> {
    const cierre = await this.cierres.ver(quien, contratoId, mes);
    return this.archivo(
      pdfDeCierre(cierre, await this.lugar(contratoId)),
      `resumen-${mes}.pdf`,
    );
  }

  private archivo(pdf: PDFKit.PDFDocument, nombre: string): StreamableFile {
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="${nombre}"`,
    });
  }

  private async lugar(contratoId: string): Promise<LugarDelPdf> {
    const { unidad } = await this.prisma.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: {
        unidad: {
          select: { nombre: true, inmueble: { select: { direccion: true } } },
        },
      },
    });
    return { unidad: unidad.nombre, direccion: unidad.inmueble.direccion };
  }
}
