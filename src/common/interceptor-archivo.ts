import {
  CallHandler,
  ExecutionContext,
  Injectable,
  mixin,
  NestInterceptor,
  PayloadTooLargeException,
  Type,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';

const BYTES_POR_MB = 1024 * 1024;

/**
 * El `FileInterceptor` de TODO endpoint de subida: igual al de Nest, pero un archivo que supera
 * `limits.fileSize` responde 413 `CARGA_DEMASIADO_GRANDE` en español y con el límite de esa ruta (B-70).
 */
export function interceptorArchivo(
  campo: string,
  opciones: MulterOptions & { limits: { fileSize: number } },
): Type<NestInterceptor> {
  const megas = Number((opciones.limits.fileSize / BYTES_POR_MB).toFixed(1));

  @Injectable()
  class InterceptorArchivo extends FileInterceptor(campo, opciones) {
    async intercept(contexto: ExecutionContext, siguiente: CallHandler) {
      try {
        // Aquí solo falla la lectura del archivo: los errores del endpoint viajan en el Observable.
        return await super.intercept(contexto, siguiente);
      } catch (error) {
        if (!(error instanceof PayloadTooLargeException)) throw error;
        throw new PayloadTooLargeException({
          codigo: 'CARGA_DEMASIADO_GRANDE',
          mensaje: `El archivo es muy grande. El tamaño máximo es ${String(megas).replace('.', ',')} MB.`,
        });
      }
    }
  }
  return mixin(InterceptorArchivo);
}
