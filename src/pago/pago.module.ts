import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IaModule } from '../ia/ia.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { ReciboModule } from '../recibo/recibo.module';
import { PrismaService } from '../prisma/prisma.service';
import { LectorComprobanteService } from './lector-comprobante/lector-comprobante.service';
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
  controllers: [PagoController],
  providers: [PagoService, LectorComprobanteService, PrismaService],
  exports: [PagoService],
})
export class PagoModule {}
