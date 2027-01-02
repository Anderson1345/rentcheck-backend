import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ArrendadorModule } from '../arrendador/arrendador.module';
import { AuthModule } from '../auth/auth.module';
import { VinculacionModule } from '../contrato/vinculacion.module';
import { AyudanteController } from './ayudante.controller';
import { AyudanteGuard } from './ayudante.guard';
import { AyudanteService } from './ayudante.service';
import { TaparLoQueNoVeInterceptor } from './lo-que-no-ve';

/**
 * Alguien que le ayuda a quien arrienda, con su propia cuenta (BK4 J3). El guardia y el interceptor corren en todas las
 * rutas; sin el encabezado `X-Ayudo-A` no hacen nada.
 */
@Module({
  imports: [AuthModule, ArrendadorModule, VinculacionModule],
  controllers: [AyudanteController],
  providers: [
    AyudanteService,
    { provide: APP_GUARD, useClass: AyudanteGuard },
    { provide: APP_INTERCEPTOR, useClass: TaparLoQueNoVeInterceptor },
  ],
})
export class AyudanteModule {}
