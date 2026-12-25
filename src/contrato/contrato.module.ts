import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { PrismaService } from '../prisma/prisma.service';
import { TopeCanonModule } from '../tope-canon/tope-canon.module';
import { ArriendoExistenteController } from './arriendo-existente.controller';
import { ArriendoExistenteService } from './arriendo-existente.service';
import { ContratoController } from './contrato.controller';
import { ContratoService } from './contrato.service';
import { CorreccionContratoService } from './correccion-contrato.service';
import { DocumentoContratoService } from './documento-contrato.service';
import { AvisoNoRenovacionService } from './aviso-no-renovacion.service';
import { PorDecidirController } from './por-decidir/por-decidir.controller';
import { PorDecidirService } from './por-decidir/por-decidir.service';
import { TerminacionAnticipadaService } from './terminacion-anticipada.service';

@Module({
  imports: [
    AuthModule,
    AlmacenamientoModule,
    TopeCanonModule,
    IdempotenciaModule,
  ],
  controllers: [
    PorDecidirController,
    ArriendoExistenteController,
    ContratoController,
  ],
  providers: [
    ContratoService,
    ArriendoExistenteService,
    CorreccionContratoService,
    DocumentoContratoService,
    TerminacionAnticipadaService,
    AvisoNoRenovacionService,
    PorDecidirService,
    PrismaService,
  ],
  exports: [
    DocumentoContratoService,
    ContratoService,
    ArriendoExistenteService,
  ],
})
export class ContratoModule {}
