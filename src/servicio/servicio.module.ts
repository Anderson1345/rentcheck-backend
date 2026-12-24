import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { PrismaService } from '../prisma/prisma.service';
import { AlDiaService } from './al-dia.service';
import { FacturaServicioService } from './factura-servicio.service';
import { ServicioInquilinoController } from './servicio-inquilino.controller';
import { ServicioUnidadService } from './servicio-unidad.service';
import { ServicioController } from './servicio.controller';

@Module({
  imports: [AuthModule, AlmacenamientoModule, IdempotenciaModule],
  controllers: [ServicioController, ServicioInquilinoController],
  providers: [
    ServicioUnidadService,
    FacturaServicioService,
    AlDiaService,
    PrismaService,
  ],
  exports: [AlDiaService, FacturaServicioService],
})
export class ServicioModule {}
