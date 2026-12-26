import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import {
  ConversacionInquilinoController,
  PreguntarController,
} from './conversacion-inquilino.controller';
import { ConversacionController } from './conversacion.controller';
import { ConversacionService } from './conversacion.service';
import { LeerConversacionesService } from './leer-conversaciones.service';
import { PreguntarService } from './preguntar.service';
import { VisitaService } from './visita/visita.service';

/** Preguntar, escribirse, visitar y llegar al contrato (BK3 H5 y H7). */
@Module({
  imports: [AnuncioModule, IdempotenciaModule],
  controllers: [
    PreguntarController,
    ConversacionController,
    ConversacionInquilinoController,
  ],
  providers: [
    PreguntarService,
    ConversacionService,
    LeerConversacionesService,
    VisitaService,
  ],
  exports: [LeerConversacionesService],
})
export class ConversacionModule {}
