import { Module } from '@nestjs/common';
import { AcuerdoModule } from '../acuerdo/acuerdo.module';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { ContratoModule } from '../contrato/contrato.module';
import { VinculacionModule } from '../contrato/vinculacion.module';
import { PrismaService } from '../prisma/prisma.service';
import { ReciboModule } from '../recibo/recibo.module';
import { BajaService } from './baja.service';
import { CuentaController } from './cuenta.controller';
import { MisDatosService } from './mis-datos.service';

@Module({
  imports: [
    AuthModule,
    AlmacenamientoModule,
    ContratoModule,
    VinculacionModule,
    ReciboModule,
    AcuerdoModule,
  ],
  controllers: [CuentaController],
  providers: [BajaService, MisDatosService, PrismaService],
})
export class CuentaModule {}
