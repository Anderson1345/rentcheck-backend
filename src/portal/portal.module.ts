import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';
import { IaModule } from '../ia/ia.module';
import { AvisosDeBusquedas } from './avisame/avisos-de-busquedas';
import {
  BusquedasController,
  DemandaController,
} from './avisame/busquedas.controller';
import { BusquedasService } from './avisame/busquedas.service';
import { EntenderController } from './entender/entender.controller';
import { EntenderService } from './entender/entender.service';
import { GuardadosController } from './guardados.controller';
import { GuardadosService } from './guardados.service';
import { HistoriaController } from './historia/historia.controller';
import { HistoriaService } from './historia/historia.service';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';

/** Buscar, comparar y guardar (BK3 H4); «Avísame», «dilo con tus palabras» y la historia del lugar (H6). */
@Module({
  imports: [AnuncioModule, IaModule],
  controllers: [
    PortalController,
    GuardadosController,
    BusquedasController,
    DemandaController,
    HistoriaController,
    EntenderController,
  ],
  providers: [
    PortalService,
    GuardadosService,
    BusquedasService,
    AvisosDeBusquedas,
    HistoriaService,
    EntenderService,
  ],
  exports: [PortalService],
})
export class PortalModule {}
