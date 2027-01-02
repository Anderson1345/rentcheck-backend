import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { VinculacionModule } from '../contrato/vinculacion.module';
import { AvisoNoRenovacionService } from '../contrato/aviso-no-renovacion.service';
import { ContratoModule } from '../contrato/contrato.module';
import { TerminacionAnticipadaService } from '../contrato/terminacion-anticipada.service';
import { PagoModule } from '../pago/pago.module';
import { ServicioModule } from '../servicio/servicio.module';
import { InicioContratoService } from './inicio-contrato.service';
import { InquilinoPanelController } from './inquilino-panel.controller';
import { InquilinoPerfilController } from './inquilino-perfil.controller';
import { InquilinoPerfilService } from './inquilino-perfil.service';
import { InquilinoPanelService } from './inquilino-panel.service';

@Module({
  imports: [
    AuthModule,
    AlmacenamientoModule,
    VinculacionModule,
    ContratoModule,
    PagoModule,
    ServicioModule,
  ],
  controllers: [InquilinoPanelController, InquilinoPerfilController],
  providers: [
    InquilinoPanelService,
    InicioContratoService,
    InquilinoPerfilService,
    TerminacionAnticipadaService,
    AvisoNoRenovacionService,
  ],
  exports: [InquilinoPanelService],
})
export class InquilinoPanelModule {}
