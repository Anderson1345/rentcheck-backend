import { Global, Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import {
  AnuncioController,
  AnuncioDeUnidadController,
} from './anuncio.controller';
import { AnuncioService } from './anuncio.service';
import { NovedadesDeAnuncio } from './novedades-anuncio';

/**
 * El anuncio de una unidad (BK3 H2) y su página pública (H3). Global solo por `NovedadesDeAnuncio`: quien cambia un precio
 * (la ficha y la unidad, en `InmuebleModule`) avisa sin tener que importar el portal.
 */
@Global()
@Module({
  imports: [AlmacenamientoModule, IdempotenciaModule],
  controllers: [AnuncioDeUnidadController, AnuncioController],
  providers: [NovedadesDeAnuncio, AnuncioService],
  exports: [NovedadesDeAnuncio],
})
export class AnuncioModule {}
