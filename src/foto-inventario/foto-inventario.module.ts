import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { FotoInventarioController } from './foto-inventario.controller';
import { FotoInventarioService } from './foto-inventario.service';

@Module({
  imports: [AuthModule, AlmacenamientoModule],
  controllers: [FotoInventarioController],
  providers: [FotoInventarioService],
})
export class FotoInventarioModule {}
