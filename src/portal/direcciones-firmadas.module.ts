import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { DireccionesFirmadas } from './direcciones-firmadas';

/** Aparte de `PortalModule` para que `AnuncioModule`, que el portal importa, también la pueda usar. */
@Module({
  imports: [AlmacenamientoModule],
  providers: [DireccionesFirmadas],
  exports: [DireccionesFirmadas],
})
export class DireccionesFirmadasModule {}
