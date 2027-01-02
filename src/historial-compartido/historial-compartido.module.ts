import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  CompartirHistorialController,
  HistorialRecibidoController,
  MiHistorialController,
} from './historial-compartido.controller';
import { HistorialCompartidoService } from './historial-compartido.service';

/** El historial que la persona deja ver a quien escoja (BK4 J4, R24). */
@Module({
  imports: [AuthModule],
  controllers: [
    MiHistorialController,
    CompartirHistorialController,
    HistorialRecibidoController,
  ],
  providers: [HistorialCompartidoService],
})
export class HistorialCompartidoModule {}
