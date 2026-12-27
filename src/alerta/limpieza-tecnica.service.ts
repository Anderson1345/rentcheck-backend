import { Injectable, Logger } from '@nestjs/common';
import { EstadoConversacion, EstadoReporteAnuncio } from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { sumarDiasUTC, sumarMesesUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import { prefijoFotoFicha } from '../inmueble/ficha/ficha.util';
import { PrismaService } from '../prisma/prisma.service';

const DIA_MS = 24 * 60 * 60 * 1000;

// Lo que dice la política de datos (`src/legal/politica.ts`): si cambia uno, cambia el otro.
export const MESES_DE_UNA_CONVERSACION_CERRADA = 12;
export const DIAS_DE_UNA_COINCIDENCIA = 30;

export const LOTE_DE_CONVERSACIONES = 200;
const LOTE_DE_COINCIDENCIAS = 1000;
const LOTE_DE_MINIATURAS = 100;
/** Con tantas seguidas, el almacén está caído: lo demás espera a mañana. */
const FALLAS_SEGUIDAS = 10;

export interface ResultadoLimpieza {
  codigos_correo: number;
  intentos_codigo: number;
  claves_idempotencia: number;
  conversaciones: number;
  coincidencias: number;
  miniaturas: number;
  errores: number;
}

/**
 * Limpieza de las tablas técnicas que crecen sin límite y de lo del portal que
 * ya cumplió su tiempo (BK3 H8). Nada con valor legal o financiero se toca, y
 * un bloqueo dura hasta que lo quite quien lo puso. Las fechas de corte se calculan en JS (no con el
 * `now()` de la base) y cada borrado va en su propio `try/catch`.
 */
@Injectable()
export class LimpiezaTecnicaService {
  private readonly logger = new Logger(LimpiezaTecnicaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  async limpiar(ahora: Date = new Date()): Promise<ResultadoLimpieza> {
    const haceUnDia = new Date(ahora.getTime() - DIA_MS);
    const haceSieteDias = new Date(ahora.getTime() - 7 * DIA_MS);
    const resultado: ResultadoLimpieza = {
      codigos_correo: 0,
      intentos_codigo: 0,
      claves_idempotencia: 0,
      conversaciones: 0,
      coincidencias: 0,
      miniaturas: 0,
      errores: 0,
    };
    const hoy = hoyEnBogota(ahora);

    // Códigos de correo consumidos o vencidos hace más de 1 día.
    await this.borrar(
      'codigos_correo',
      resultado,
      async () =>
        (
          await this.prisma.codigoCorreo.deleteMany({
            where: {
              OR: [
                { consumido_en: { lt: haceUnDia } },
                { expira_en: { lt: haceUnDia } },
              ],
            },
          })
        ).count,
    );

    // Intentos sin bloqueo vigente y sin actividad hace más de 1 día.
    await this.borrar(
      'intentos_codigo',
      resultado,
      async () =>
        (
          await this.prisma.intentoCodigo.deleteMany({
            where: {
              actualizado_en: { lt: haceUnDia },
              OR: [
                { bloqueado_hasta: null },
                { bloqueado_hasta: { lte: ahora } },
              ],
            },
          })
        ).count,
    );

    // Claves de idempotencia de más de 7 días.
    await this.borrar(
      'claves_idempotencia',
      resultado,
      async () =>
        (
          await this.prisma.claveIdempotencia.deleteMany({
            where: { creado_en: { lt: haceSieteDias } },
          })
        ).count,
    );

    await this.borrar('conversaciones', resultado, () =>
      this.conversacionesViejas(
        inicioDelDiaBogota(
          sumarMesesUTC(hoy, -MESES_DE_UNA_CONVERSACION_CERRADA),
        ),
      ),
    );
    await this.borrar('coincidencias', resultado, () =>
      this.coincidenciasDeCerrados(
        inicioDelDiaBogota(sumarDiasUTC(hoy, -DIAS_DE_UNA_COINCIDENCIA)),
      ),
    );
    await this.borrar('miniaturas', resultado, () =>
      this.miniaturasRetiradas(resultado),
    );

    return resultado;
  }

  /**
   * Las que se cerraron antes de `corte` sin llegar a un contrato, con sus mensajes y visitas. Una con un reporte por revisar
   * espera: es lo único que tiene quien revisa. La que alguien esté usando, o el anuncio que estén reportando, se deja para
   * mañana.
   */
  private async conversacionesViejas(corte: Date): Promise<number> {
    let borradas = 0;
    for (;;) {
      const { lote, count } = await this.prisma.$transaction(async (tx) => {
        const lote = await tx.$queryRaw<{ id: string }[]>`
          SELECT c.id FROM "Conversacion" c
          JOIN "Anuncio" a ON a.id = c.anuncio_id
          WHERE c.estado = ${EstadoConversacion.CERRADA}::"EstadoConversacion"
            AND c.cerrada_en < ${corte}
            AND c.contrato_id IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM "ReporteAnuncio" r
              WHERE r.estado = ${EstadoReporteAnuncio.POR_REVISAR}::"EstadoReporteAnuncio"
                AND r.anuncio_id = c.anuncio_id AND r.inquilino_id = c.inquilino_id)
          ORDER BY c.cerrada_en
          LIMIT ${LOTE_DE_CONVERSACIONES}
          FOR UPDATE OF c SKIP LOCKED
          FOR KEY SHARE OF a SKIP LOCKED`;
        // Un reporte nuevo espera por el anuncio, y ya no encuentra la conversación; uno que ya entró se ve aquí.
        const { count } = await tx.conversacion.deleteMany({
          where: {
            id: { in: lote.map(({ id }) => id) },
            reportes: { none: { estado: EstadoReporteAnuncio.POR_REVISAR } },
          },
        });
        return { lote: lote.length, count };
      });
      borradas += count;
      if (count === 0 || lote < LOTE_DE_CONVERSACIONES) return borradas;
    }
  }

  /** Impiden avisar dos veces lo mismo: un anuncio cerrado ya no se avisa. */
  private async coincidenciasDeCerrados(corte: Date): Promise<number> {
    let borradas = 0;
    for (;;) {
      const count = await this.prisma.$executeRaw`
        DELETE FROM "CoincidenciaBusqueda" WHERE id IN (
          SELECT c.id FROM "CoincidenciaBusqueda" c
          JOIN "Anuncio" a ON a.id = c.anuncio_id
          WHERE a.cerrado_en < ${corte}
          LIMIT ${LOTE_DE_COINCIDENCIAS}
          FOR UPDATE OF c SKIP LOCKED)`;
      borradas += count;
      if (count < LOTE_DE_COINCIDENCIAS) return borradas;
    }
  }

  /**
   * La miniatura de una foto que ya no está en la ficha. Primero el archivo y después la fila: si el almacén falla, la ruta
   * sigue guardada y se intenta otra vez mañana. La fila se queda, porque una entrega puede venir de ella.
   */
  private async miniaturasRetiradas(
    resultado: ResultadoLimpieza,
  ): Promise<number> {
    let borradas = 0;
    let fallas = 0;
    let seguidas = 0;
    let desde: string | undefined;
    let lote: number;
    do {
      const fotos = await this.prisma.fotoUnidad.findMany({
        where: {
          retirada_en: { not: null },
          miniatura_ruta: { not: null },
          id: { gt: desde },
        },
        orderBy: { id: 'asc' },
        take: LOTE_DE_MINIATURAS,
        select: {
          id: true,
          unidad_id: true,
          miniatura_ruta: true,
          unidad: { select: { inmueble_id: true } },
        },
      });
      lote = fotos.length;
      desde = fotos.at(-1)?.id;
      for (const { id, unidad_id, unidad, miniatura_ruta } of fotos) {
        const prefijo = prefijoFotoFicha(unidad.inmueble_id, unidad_id);
        try {
          if (miniatura_ruta?.startsWith(prefijo)) {
            await this.almacenamiento.eliminarArchivo(miniatura_ruta);
          }
        } catch {
          fallas += 1;
          seguidas += 1;
          if (seguidas >= FALLAS_SEGUIDAS) break;
          continue;
        }
        seguidas = 0;
        borradas += (
          await this.prisma.fotoUnidad.updateMany({
            where: { id, miniatura_ruta },
            data: { miniatura_ruta: null },
          })
        ).count;
      }
    } while (lote === LOTE_DE_MINIATURAS && seguidas < FALLAS_SEGUIDAS);
    if (fallas > 0) {
      resultado.errores += 1;
      this.logger.warn(
        `No se pudieron borrar ${fallas} miniatura(s) de fotos retiradas. Se intenta otra vez mañana.`,
      );
    }
    return borradas;
  }

  private async borrar(
    tabla: Exclude<keyof ResultadoLimpieza, 'errores'>,
    resultado: ResultadoLimpieza,
    accion: () => Promise<number>,
  ): Promise<void> {
    try {
      resultado[tabla] = await accion();
    } catch (error) {
      resultado.errores += 1;
      this.logger.error(
        `No se pudo limpiar ${tabla}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
