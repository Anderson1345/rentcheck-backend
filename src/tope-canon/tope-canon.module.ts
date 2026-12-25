import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TopeCanonController } from './tope-canon.controller';
import { TopeCanonService } from './tope-canon.service';

/** Tope legal del canon de una unidad (RP06-A): `GET /unidades/:id/tope-canon` y el servicio que usa contrato. */
@Module({
  imports: [AuthModule],
  controllers: [TopeCanonController],
  providers: [TopeCanonService],
  exports: [TopeCanonService],
})
export class TopeCanonModule {}
