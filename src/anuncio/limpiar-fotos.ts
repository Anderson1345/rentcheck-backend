import type { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { borrarFotoPropia } from '../common/foto-perfil';
import { detectarTipoArchivo } from '../common/validar-contenido-archivo';
import { bloquearUnidad } from '../contrato/reglas-contrato';
import { prefijoFotoFicha } from '../inmueble/ficha/ficha.util';
import { quitarUbicacion } from '../inmueble/ficha/quitar-ubicacion';
import type { PrismaService } from '../prisma/prisma.service';

/** De a pocas: cada una se descarga completa y el servidor tiene poca memoria. */
const A_LA_VEZ = 3;

interface Herramientas {
  prisma: PrismaService;
  almacenamiento: AlmacenamientoService;
  logger: Logger;
}

/**
 * Le quita los datos de ubicación a las fotos de la ficha que llegaron antes de que se hiciera al subirlas (BK3 H2). Cada
 * una pasa a un archivo nuevo, se cambia la ruta y se borra el anterior; la copia de una entrega es otro archivo y no se
 * toca. Fuera de toda transacción. Nunca falla: la que no se puede queda sin `sin_ubicacion_en` y no sale en el anuncio.
 */
export async function limpiarFotosDeLaFicha(
  herramientas: Herramientas,
  { inmuebleId, unidadId }: { inmuebleId: string; unidadId: string },
): Promise<void> {
  const prefijo = prefijoFotoFicha(inmuebleId, unidadId);
  const fotos = await herramientas.prisma.fotoUnidad.findMany({
    where: {
      unidad_id: unidadId,
      retirada_en: null,
      sin_ubicacion_en: null,
      ruta: { startsWith: prefijo },
    },
    select: { id: true, ruta: true },
  });
  for (let i = 0; i < fotos.length; i += A_LA_VEZ) {
    await Promise.all(
      fotos.slice(i, i + A_LA_VEZ).map(async (foto) => {
        try {
          await limpiarFoto(herramientas, foto, unidadId, prefijo);
        } catch {
          herramientas.logger.warn(
            `No se pudo limpiar la foto ${foto.id} de la ficha.`,
          );
        }
      }),
    );
  }
}

async function limpiarFoto(
  { prisma, almacenamiento, logger }: Herramientas,
  { id, ruta }: { id: string; ruta: string },
  unidadId: string,
  prefijo: string,
): Promise<void> {
  const original = await almacenamiento.descargarArchivo(ruta);
  const limpia = quitarUbicacion(original);
  const tipo = limpia && detectarTipoArchivo(limpia);
  if (!limpia || !tipo) {
    logger.warn(`La foto ${id} de la ficha no se puede limpiar: está dañada.`);
    return;
  }
  const nueva = `${prefijo}foto-${randomUUID()}${tipo.extension}`;
  await almacenamiento.subirArchivo(limpia, nueva, tipo.mimetype);
  let sobra = nueva;
  try {
    // Con la unidad bloqueada, como quien la elimina. Solo si la fila sigue con el archivo que se limpió: si otra
    // publicación llegó antes o la foto se quitó, sobra el nuevo y no el que quedó en uso.
    const cambio = await prisma.$transaction(async (tx) => {
      await bloquearUnidad(tx, unidadId);
      return tx.fotoUnidad.updateMany({
        where: { id, ruta, retirada_en: null, sin_ubicacion_en: null },
        data: { ruta: nueva, sin_ubicacion_en: new Date() },
      });
    });
    if (cambio.count > 0) sobra = ruta;
  } finally {
    await borrarFotoPropia(
      almacenamiento,
      sobra,
      prefijo,
      logger,
      `un archivo que sobró al limpiar la foto ${id}`,
    );
  }
}
