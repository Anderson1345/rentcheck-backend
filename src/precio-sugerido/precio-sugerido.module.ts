import { Module } from '@nestjs/common';
import { IaModule } from '../ia/ia.module';
import { PrecioSugeridoService } from './precio-sugerido.service';

/** Módulo de lógica interna, preparado para importar desde la siguiente entrega. */
@Module({
  imports: [IaModule],
  providers: [PrecioSugeridoService],
  exports: [PrecioSugeridoService],
})
export class PrecioSugeridoModule {}
