import { Injectable, Logger } from '@nestjs/common';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import {
  armarAnuncioPublico,
  type DatosDelAnuncio,
  type OpcionesDelCuerpo,
  rutasDelAnuncio,
} from '../anuncio-publico';
import type { AnuncioPublicoDto } from '../dto/anuncio-publico.dto';

/** Arma el cuerpo público de varios anuncios con una sola petición al almacenamiento. */
@Injectable()
export class CuerpoDelAnuncio {
  private readonly logger = new Logger(CuerpoDelAnuncio.name);

  constructor(private readonly almacenamiento: AlmacenamientoService) {}

  /** En el mismo orden. Una foto que no se pudo firmar queda en null y no tumba lo demás. */
  async armar(
    filas: readonly DatosDelAnuncio[],
    opciones: OpcionesDelCuerpo,
  ): Promise<AnuncioPublicoDto[]> {
    const urls = await this.firmar(
      filas.flatMap((fila) => rutasDelAnuncio(fila, opciones)),
    );
    return filas.map((fila) =>
      armarAnuncioPublico(fila, (ruta) => urls.get(ruta) ?? null, opciones),
    );
  }

  private async firmar(rutas: string[]): Promise<Map<string, string | null>> {
    try {
      return await this.almacenamiento.generarUrlsFirmadas(rutas);
    } catch {
      this.logger.warn(
        `No se pudieron firmar ${rutas.length} fotos de anuncios.`,
      );
      return new Map();
    }
  }
}
