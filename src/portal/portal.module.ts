import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';

/** Buscar, comparar, guardar y «Avísame» (BK3 H4 y H6). */
@Module({ imports: [AnuncioModule] })
export class PortalModule {}
