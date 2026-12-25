import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IaModule } from '../ia/ia.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { ReciboModule } from '../recibo/recibo.module';
import { PrismaService } from '../prisma/prisma.service';
import {
  ConfirmarPagosController,
  PagoAnotadoController,
  PagoDesacuerdoController,
  PagoDesacuerdoInquilinoController,
} from './desacuerdo/pago-desacuerdo.controller';
import { FotoVersionService } from './desacuerdo/foto-version.service';
import { PagoDesacuerdoService } from './desacuerdo/pago-desacuerdo.service';
import {
  SaldoAnteriorController,
  SaldoAnteriorInquilinoController,
} from './desacuerdo/saldo-anterior.controller';
import { SaldoAnteriorService } from './desacuerdo/saldo-anterior.service';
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
    ConfirmarPagosController,
    SaldoAnteriorController,
    SaldoAnteriorInquilinoController,
  ],
  providers: [
    PagoService,
    PagoAnotadoService,
    PagoDesacuerdoService,
    SaldoAnteriorService,
    FotoVersionService,
    LectorComprobanteService,
    PrismaService,
  ],
  exports: [PagoService],
})
export class PagoModule {}
