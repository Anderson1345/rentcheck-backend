import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { GastoController } from './gasto.controller';
import { GastoService } from './gasto.service';
import { ResumenGastoService } from './resumen-gasto.service';

/** Lo que gasta quien arrienda y el resumen del año (BK4 J2). */
@Module({
  imports: [AuthModule, AlmacenamientoModule, IdempotenciaModule],
  controllers: [GastoController],
  providers: [GastoService, ResumenGastoService],
})
export class GastoModule {}
