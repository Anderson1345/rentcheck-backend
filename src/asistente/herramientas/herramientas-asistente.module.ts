import { Module } from '@nestjs/common';
import { ArrendadorModule } from '../../arrendador/arrendador.module';
import { ContratoModule } from '../../contrato/contrato.module';
import { InquilinoPanelModule } from '../../inquilino-panel/inquilino-panel.module';
import { PagoModule } from '../../pago/pago.module';
import { ReciboModule } from '../../recibo/recibo.module';
import { PrismaService } from '../../prisma/prisma.service';
import { LecturasAsistenteService } from './lecturas-asistente.service';
import { HerramientasAsistenteService } from './herramientas-asistente.service';

@Module({
  imports: [
    ArrendadorModule,
    PagoModule,
    ContratoModule,
    InquilinoPanelModule,
    ReciboModule,
  ],
  providers: [
    HerramientasAsistenteService,
    LecturasAsistenteService,
    PrismaService,
  ],
  exports: [HerramientasAsistenteService],
})
export class HerramientasAsistenteModule {}
