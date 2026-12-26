import { Injectable, Logger } from '@nestjs/common';

type Oyente = (anuncioId: string) => Promise<void>;

/**
 * Un anuncio se publicó, se activó o bajó de precio (BK3). Quien lo cambia llama `hubo` DESPUÉS de confirmar la
 * transacción; «Avísame» se apunta con `alHaber`. Así `src/anuncio` no depende de `src/portal`.
 */
@Injectable()
export class NovedadesDeAnuncio {
  private readonly logger = new Logger(NovedadesDeAnuncio.name);
  private readonly oyentes: Oyente[] = [];

  alHaber(oyente: Oyente): void {
    this.oyentes.push(oyente);
  }

  /** Nunca falla: lo que se publicó ya quedó publicado. */
  async hubo(anuncioId: string): Promise<void> {
    for (const oyente of this.oyentes) {
      try {
        await oyente(anuncioId);
      } catch (error) {
        this.logger.error(
          `No se pudo avisar la novedad del anuncio ${anuncioId}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
  }
}
