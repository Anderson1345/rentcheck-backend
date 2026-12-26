import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';

/** Reportar un anuncio y bloquear a alguien (BK3 H3). */
@Module({ imports: [AnuncioModule] })
export class ReporteModule {}
