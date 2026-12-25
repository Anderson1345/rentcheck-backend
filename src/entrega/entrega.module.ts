import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { PrismaService } from '../prisma/prisma.service';
import {
  EntregaArrendadorController,
  EntregaInquilinoController,
} from './entrega.controller';
import { EntregaService } from './entrega.service';

@Module({
  imports: [AuthModule, AlmacenamientoModule, IdempotenciaModule],
  controllers: [EntregaArrendadorController, EntregaInquilinoController],
  providers: [EntregaService, PrismaService],
})
export class EntregaModule {}
