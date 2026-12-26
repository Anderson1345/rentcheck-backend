import { Module } from '@nestjs/common';
import { NovedadesDeAnuncio } from './novedades-anuncio';

/** El anuncio de una unidad (BK3 H2) y su página pública (H3). */
@Module({
  providers: [NovedadesDeAnuncio],
  exports: [NovedadesDeAnuncio],
})
export class AnuncioModule {}
