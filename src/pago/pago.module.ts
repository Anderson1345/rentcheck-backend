import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IaModule } from '../ia/ia.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { ReciboModule } from '../recibo/recibo.module';
import { PrismaService } from '../prisma/prisma.service';
import {
  PagoAnotadoController,
  PagoDesacuerdoController,
  PagoDesacuerdoInquilinoController,
} from './desacuerdo/pago-desacuerdo.controller';
import { PagoDesacuerdoService } from './desacuerdo/pago-desacuerdo.service';
import { LectorComprobanteService } from './lector-comprobante/lector-comprobante.service';
import { PagoAnotadoService } from './pago-anotado.service';
import { PagoController } from './pago.controller';
import { PagoService } from './pago.service';

@Module({
  imports: [
    AuthModule,
    AlmacenamientoModule,
    IaModule,
    IdempotenciaModule,
    ReciboModule,
  ],
  controllers: [
    PagoController,
    PagoAnotadoController,
    PagoDesacuerdoController,
    PagoDesacuerdoInquilinoController,
  ],
  providers: [
    PagoService,
    PagoAnotadoService,
    PagoDesacuerdoService,
    LectorComprobanteService,
    PrismaService,
  ],
  exports: [PagoService],
})
export class PagoModule {}
