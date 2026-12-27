import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AnuncioModule } from '../anuncio/anuncio.module';
import { VinculacionModule } from '../contrato/vinculacion.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import {
  ContratoLlenoController,
  ContratoPorAceptarController,
} from './contrato/contrato-conversacion.controller';
import { ContratoConversacionService } from './contrato/contrato-conversacion.service';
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
  imports: [
    AnuncioModule,
    IdempotenciaModule,
    AlmacenamientoModule,
    VinculacionModule,
  ],
  controllers: [
    PreguntarController,
    ConversacionController,
    ConversacionInquilinoController,
    ContratoLlenoController,
    ContratoPorAceptarController,
  ],
  providers: [
    PreguntarService,
    ConversacionService,
    LeerConversacionesService,
    VisitaService,
    ContratoConversacionService,
  ],
  exports: [LeerConversacionesService],
})
export class ConversacionModule {}
