import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ServicioModule } from '../servicio/servicio.module';
import { CierreService } from './cierre.service';
import { DocumentosHistoriaService } from './documentos-historia.service';
import {
  HistoriaController,
  HistoriaInquilinoController,
  HistoriaUnidadController,
} from './historia.controller';
import { HistoriaService } from './historia.service';

@Module({
  imports: [AuthModule, ServicioModule],
  controllers: [
    HistoriaController,
    HistoriaInquilinoController,
    HistoriaUnidadController,
  ],
  providers: [HistoriaService, CierreService, DocumentosHistoriaService],
  exports: [HistoriaService],
})
export class HistoriaModule {}
