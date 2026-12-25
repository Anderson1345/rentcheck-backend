import type { Logger } from '@nestjs/common';
import { ZipArchive } from 'archiver';
import { PassThrough, type Readable } from 'node:stream';

export interface ZipAbierto {
  /** Escribe un archivo y espera a que salga: así nunca hay dos en memoria. */
  agregar: (nombre: string, contenido: Buffer | Readable) => Promise<void>;
  /** Quien lo pidió cerró la conexión: no vale la pena bajar nada más. */
  cancelado: () => boolean;
}

/**
 * Un ZIP que sale a medida que se llena, como el de documentos del inmueble (B-44). Si quien lo pidió cierra la conexión,
 * se aborta; si llenarlo falla, la conexión se corta, porque las cabeceras ya salieron.
 */
export function crearZipPorFlujo(
  logger: Logger,
  que: string,
  llenar: (zip: ZipAbierto) => Promise<void>,
): PassThrough {
  const archivo = new ZipArchive({ zlib: { level: 6 } });
  const salida = new PassThrough();
  let cancelado = false;
  let despertar = () => {};
  const cancelar = () => {
    cancelado = true;
    despertar();
  };
  const fallar = (error: unknown) => {
    if (cancelado) return;
    const causa = error instanceof Error ? error : new Error(String(error));
    logger.error(`Error al generar ${que}`, causa.stack);
    cancelar();
    salida.destroy(causa);
  };
  archivo.on('error', fallar);
  salida.once('close', () => {
    if (salida.readableEnded || cancelado) return;
    logger.warn(`${que} cancelado: se cerró la conexión antes de terminar.`);
    cancelar();
    archivo.abort();
  });
  archivo.pipe(salida);

  const agregar = (nombre: string, contenido: Buffer | Readable) =>
    new Promise<void>((resolver) => {
      if (cancelado) {
        resolver();
        return;
      }
      const alSalir = (entrada: { name: string }) => {
        if (entrada.name === nombre) terminar();
      };
      const terminar = () => {
        archivo.off('entry', alSalir);
        despertar = () => {};
        // Un PDF a medio hacer deja de bajar fotos.
        if (cancelado && !Buffer.isBuffer(contenido)) contenido.destroy();
        resolver();
      };
      archivo.on('entry', alSalir);
      despertar = terminar;
      if (!Buffer.isBuffer(contenido)) contenido.once('error', fallar);
      archivo.append(contenido, { name: nombre });
    });

  llenar({ agregar, cancelado: () => cancelado })
    .then(() => (cancelado ? undefined : archivo.finalize()))
    .catch(fallar);
  return salida;
}
