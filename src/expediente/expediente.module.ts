import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { HistoriaModule } from '../historia/historia.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { PrismaService } from '../prisma/prisma.service';
import { AvisoCobroService } from './aviso-cobro.service';
import {
  AvisoCobroController,
  ExpedienteArrendadorController,
  ExpedienteInquilinoController,
  SoporteArrendadorController,
  SoporteInquilinoController,
} from './expediente.controller';
import { ExpedienteService } from './expediente.service';
import { SoporteService } from './soporte.service';

@Module({
  imports: [
    AuthModule,
    AlmacenamientoModule,
    HistoriaModule,
    IdempotenciaModule,
  ],
  controllers: [
    AvisoCobroController,
    SoporteArrendadorController,
    SoporteInquilinoController,
    ExpedienteArrendadorController,
    ExpedienteInquilinoController,
  ],
  providers: [
    AvisoCobroService,
    SoporteService,
    ExpedienteService,
    PrismaService,
  ],
})
export class ExpedienteModule {}
