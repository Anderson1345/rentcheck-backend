import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { IaModule } from '../ia/ia.module';
import { PrismaService } from '../prisma/prisma.service';
import { TopeCanonModule } from '../tope-canon/tope-canon.module';
import { EstimacionUnidadService } from './estimacion-unidad.service';
import { PrecioSugeridoController } from './precio-sugerido.controller';
import { PrecioSugeridoService } from './precio-sugerido.service';

/** Precio sugerido del arriendo: `POST /unidades/:id/precio-sugerido`. Solo calcula; no guarda nada. */
@Module({
  imports: [AuthModule, IaModule, TopeCanonModule],
  controllers: [PrecioSugeridoController],
  providers: [PrecioSugeridoService, EstimacionUnidadService, PrismaService],
})
export class PrecioSugeridoModule {}
