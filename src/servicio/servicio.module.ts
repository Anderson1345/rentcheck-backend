import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { PrismaService } from '../prisma/prisma.service';
import { AlDiaService } from './al-dia.service';
import { FacturaServicioService } from './factura-servicio.service';
import { ReglaRepartoService } from './reparto/regla-reparto.service';
import {
  RepartoController,
  RepartoInquilinoController,
} from './reparto/reparto.controller';
import { RepartoService } from './reparto/reparto.service';
import { ServicioInquilinoController } from './servicio-inquilino.controller';
import { ServicioUnidadService } from './servicio-unidad.service';
import { ServicioController } from './servicio.controller';

@Module({
  imports: [AuthModule, AlmacenamientoModule, IdempotenciaModule],
  controllers: [
    ServicioController,
    ServicioInquilinoController,
    RepartoController,
    RepartoInquilinoController,
  ],
  providers: [
    ServicioUnidadService,
    FacturaServicioService,
    AlDiaService,
    ReglaRepartoService,
    RepartoService,
    PrismaService,
  ],
  exports: [AlDiaService, FacturaServicioService],
})
export class ServicioModule {}
