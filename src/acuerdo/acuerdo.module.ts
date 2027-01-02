import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import {
  AcuerdoArrendadorController,
  AcuerdoInquilinoController,
  VerificacionAcuerdoController,
} from './acuerdo.controller';
import { AcuerdoService } from './acuerdo.service';
import { DocumentoAcuerdoService } from './documento-acuerdo.service';

@Module({
  imports: [AuthModule, AlmacenamientoModule, IdempotenciaModule],
  controllers: [
    AcuerdoArrendadorController,
    AcuerdoInquilinoController,
    VerificacionAcuerdoController,
  ],
  providers: [AcuerdoService, DocumentoAcuerdoService],
  exports: [DocumentoAcuerdoService],
})
export class AcuerdoModule {}
