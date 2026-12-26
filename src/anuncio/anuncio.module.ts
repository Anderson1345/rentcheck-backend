import { Global, Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { DireccionesFirmadasModule } from '../portal/direcciones-firmadas.module';
import {
  AnuncioController,
  AnuncioDeUnidadController,
} from './anuncio.controller';
import { AnuncioService } from './anuncio.service';
import { LetreroController } from './letrero/letrero.controller';
import { NovedadesDeAnuncio } from './novedades-anuncio';
import { CuerpoDelAnuncio } from './publico/cuerpo-del-anuncio.service';
import { PaginaAnuncioController } from './publico/pagina-anuncio.controller';
import { PaginaAnuncioService } from './publico/pagina-anuncio.service';

/**
 * El anuncio de una unidad (BK3 H2) y su página pública (H3). Global solo por `NovedadesDeAnuncio`: quien cambia un precio
 * (la ficha y la unidad, en `InmuebleModule`) avisa sin tener que importar el portal.
 */
@Global()
@Module({
  imports: [
    AlmacenamientoModule,
    DireccionesFirmadasModule,
    IdempotenciaModule,
  ],
  controllers: [
    AnuncioDeUnidadController,
    AnuncioController,
    PaginaAnuncioController,
    LetreroController,
  ],
  providers: [
    NovedadesDeAnuncio,
    AnuncioService,
    CuerpoDelAnuncio,
    PaginaAnuncioService,
  ],
  exports: [NovedadesDeAnuncio, CuerpoDelAnuncio],
})
export class AnuncioModule {}
