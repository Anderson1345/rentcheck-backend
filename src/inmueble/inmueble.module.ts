import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { FichaController } from './ficha/ficha.controller';
import { FichaService } from './ficha/ficha.service';
import { InmuebleController } from './inmueble.controller';
import { InmuebleService } from './inmueble.service';

@Module({
  imports: [AlmacenamientoModule, IdempotenciaModule],
  controllers: [InmuebleController, FichaController],
  providers: [InmuebleService, FichaService],
})
export class InmuebleModule {}
