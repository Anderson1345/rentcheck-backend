import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';
import { AvisosDeBusquedas } from './avisame/avisos-de-busquedas';
import {
  BusquedasController,
  DemandaController,
} from './avisame/busquedas.controller';
import { BusquedasService } from './avisame/busquedas.service';
import { GuardadosController } from './guardados.controller';
import { GuardadosService } from './guardados.service';
import { HistoriaController } from './historia/historia.controller';
import { HistoriaService } from './historia/historia.service';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';

/** Buscar, comparar, guardar y «Avísame» (BK3 H4 y H6). */
@Module({
  imports: [AnuncioModule],
  controllers: [
    PortalController,
    GuardadosController,
    BusquedasController,
    DemandaController,
    HistoriaController,
  ],
  providers: [
    PortalService,
    GuardadosService,
    BusquedasService,
    AvisosDeBusquedas,
    HistoriaService,
  ],
  exports: [PortalService],
})
export class PortalModule {}
