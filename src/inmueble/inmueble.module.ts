import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { PrismaService } from '../prisma/prisma.service';
import { FichaController } from './ficha/ficha.controller';
import { FichaService } from './ficha/ficha.service';
import { InmuebleController } from './inmueble.controller';
import { InmuebleService } from './inmueble.service';

@Module({
  imports: [AlmacenamientoModule, IdempotenciaModule],
  controllers: [InmuebleController, FichaController],
  providers: [InmuebleService, FichaService, PrismaService],
})
export class InmuebleModule {}
