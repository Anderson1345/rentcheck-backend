import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';

/** Preguntar, escribirse, visitar y llegar al contrato (BK3 H5 y H7). */
@Module({ imports: [AnuncioModule] })
export class ConversacionModule {}
