import type { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { extensionDeComprobante } from './comprobante-tipo.util';

/**
 * Sube un archivo fuera de la transacción, con nombre del servidor y bajo `carpeta`, y lo borra si `guardar` falla.
 * `guardar` recibe la ruta (null sin archivo) y hace la transacción.
 */
export async function conArchivoSubido<T>(
  almacenamiento: AlmacenamientoService,
  logger: Logger,
  carpeta: string,
  archivo: Pick<Express.Multer.File, 'buffer' | 'mimetype'> | undefined,
  guardar: (ruta: string | null) => Promise<T>,
): Promise<T> {
  if (!archivo) return guardar(null);
  const ruta = `${carpeta}/${randomUUID()}${extensionDeComprobante(archivo.mimetype) ?? ''}`;
  await almacenamiento.subirArchivo(archivo.buffer, ruta, archivo.mimetype);
  try {
    return await guardar(ruta);
  } catch (error) {
    try {
      await almacenamiento.eliminarArchivo(ruta);
    } catch {
      logger.warn('No se pudo eliminar un archivo huérfano del bucket.');
    }
    throw error;
  }
}
