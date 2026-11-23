import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { ReciboModule } from '../recibo/recibo.module';
import { PrismaService } from '../prisma/prisma.service';
import { PagoController } from './pago.controller';
import { PagoService } from './pago.service';

@Module({
  imports: [AuthModule, AlmacenamientoModule, IdempotenciaModule, ReciboModule],
  controllers: [PagoController],
  providers: [PagoService, PrismaService],
  exports: [PagoService],
})
export class PagoModule {}
