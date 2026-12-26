import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { NovedadesDeAnuncio } from '../../anuncio/novedades-anuncio';
import { PrismaService } from '../../prisma/prisma.service';
import { avisarNovedad } from './avisar';

/**
 * Avisa a quien busca apenas sale un anuncio (BK3 H6). Quien publica no espera: los avisos salen después, de a un anuncio.
 * Si el servidor se apaga antes, o algo falla, nada se pierde: salen en el aviso de una vez al día.
 */
@Injectable()
export class AvisosDeBusquedas implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AvisosDeBusquedas.name);
  private cola: Promise<void> = Promise.resolve();

  constructor(
    private readonly novedades: NovedadesDeAnuncio,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.novedades.alHaber((anuncioId) => {
      this.cola = this.cola.then(() => this.avisar(anuncioId));
      return Promise.resolve();
    });
  }

  onModuleDestroy(): Promise<void> {
    return this.alTerminar();
  }

  /** Cuando ya salió todo lo que estaba pendiente. */
  alTerminar(): Promise<void> {
    return this.cola;
  }

  private async avisar(anuncioId: string): Promise<void> {
    try {
      await avisarNovedad(this.prisma, anuncioId);
    } catch (error) {
      this.logger.error(
        `No se pudo avisar a quien busca del anuncio ${anuncioId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
