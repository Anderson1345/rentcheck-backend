import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';
import {
  BloqueoArrendadorController,
  BloqueoInquilinoController,
  BloqueoPorAnuncioController,
} from './bloqueo.controller';
import { BloqueoService } from './bloqueo.service';
import {
  ExplicacionController,
  ReportarController,
} from './reporte.controller';
import { ReporteService } from './reporte.service';
import { RevisionController } from './revision.controller';
import { RevisionService } from './revision.service';

/** Reportar un anuncio y bloquear a alguien (BK3 H3). */
@Module({
  imports: [AnuncioModule],
  controllers: [
    ReportarController,
    ExplicacionController,
    BloqueoArrendadorController,
    BloqueoInquilinoController,
    BloqueoPorAnuncioController,
    RevisionController,
  ],
  providers: [ReporteService, BloqueoService, RevisionService],
})
export class ReporteModule {}
