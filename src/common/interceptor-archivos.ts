import {
  CallHandler,
  ExecutionContext,
  Injectable,
  mixin,
  NestInterceptor,
  PayloadTooLargeException,
  Type,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { validarContenidoArchivo } from './validar-contenido-archivo';

const BYTES_POR_MB = 1024 * 1024;

export type ArchivosPorCampo = Partial<Record<string, Express.Multer.File[]>>;

/**
 * Varios archivos en una sola petición, uno por campo y todos opcionales. Es `interceptorArchivo` más
 * `interceptorContenidoArchivo` juntos: 413 en español con el límite de la ruta y 415 si el contenido no es del tipo.
 */
export function interceptorArchivosValidados(
  campos: readonly string[],
  tipos: string[],
  tamanoMaximo: number,
): Type<NestInterceptor> {
  const megas = String(tamanoMaximo / BYTES_POR_MB).replace('.', ',');

  @Injectable()
  class InterceptorArchivos extends FileFieldsInterceptor(
    campos.map((name) => ({ name, maxCount: 1 })),
    { storage: memoryStorage(), limits: { fileSize: tamanoMaximo } },
  ) {
    async intercept(contexto: ExecutionContext, siguiente: CallHandler) {
      const validado: CallHandler = {
        handle: () => {
          const { files } = contexto
            .switchToHttp()
            .getRequest<{ files?: ArchivosPorCampo }>();
          for (const archivo of Object.values(files ?? {}).flat()) {
            if (archivo) validarContenidoArchivo(archivo, tipos);
          }
          return siguiente.handle();
        },
      };
      try {
        return await super.intercept(contexto, validado);
      } catch (error) {
        if (!(error instanceof PayloadTooLargeException)) throw error;
        throw new PayloadTooLargeException({
          codigo: 'CARGA_DEMASIADO_GRANDE',
          mensaje: `El archivo es muy grande. El tamaño máximo es ${megas} MB.`,
        });
      }
    }
  }
  return mixin(InterceptorArchivos);
}
