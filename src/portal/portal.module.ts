import { Module } from '@nestjs/common';
import { AnuncioModule } from '../anuncio/anuncio.module';
import { DireccionesFirmadasModule } from './direcciones-firmadas.module';
import { GuardadosController } from './guardados.controller';
import { GuardadosService } from './guardados.service';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';

/** Buscar, comparar, guardar y «Avísame» (BK3 H4 y H6). */
@Module({
  imports: [AnuncioModule, DireccionesFirmadasModule],
  controllers: [PortalController, GuardadosController],
  providers: [PortalService, GuardadosService],
  exports: [PortalService],
})
export class PortalModule {}
