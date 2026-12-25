import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { extensionDeComprobante } from '../../common/comprobante-tipo.util';

/** Sube la foto de una versión fuera de la transacción y la borra si la base no la acepta. */
@Injectable()
export class FotoVersionService {
  private readonly logger = new Logger(FotoVersionService.name);

  constructor(private readonly almacenamiento: AlmacenamientoService) {}

  exigirContenido(
    texto: string | undefined,
    foto: Express.Multer.File | undefined,
  ): void {
    if (texto === undefined && !foto) {
      throw new BadRequestException({
        codigo: 'VERSION_VACIA',
        mensaje: 'Escribe algo o adjunta una foto.',
      });
    }
  }

  /** `guardar` recibe la ruta ya subida (null sin foto) y hace la transacción. */
  async conFoto(
    contratoId: string,
    foto: Express.Multer.File | undefined,
    guardar: (ruta: string | null) => Promise<void>,
  ): Promise<void> {
    if (!foto) {
      return guardar(null);
    }
    const ruta = `desacuerdos/${contratoId}/${randomUUID()}${extensionDeComprobante(foto.mimetype) ?? ''}`;
    await this.almacenamiento.subirArchivo(foto.buffer, ruta, foto.mimetype);
    try {
      await guardar(ruta);
    } catch (error) {
      try {
        await this.almacenamiento.eliminarArchivo(ruta);
      } catch {
        this.logger.warn(
          'No se pudo eliminar una foto huérfana de desacuerdo.',
        );
      }
      throw error;
    }
  }
}
