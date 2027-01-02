import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { AyudanteGuard } from './ayudante.guard';

/** Alguien que le ayuda a quien arrienda, con su propia cuenta (BK4 J3). El guardia corre en todas las rutas. */
@Module({
  imports: [AuthModule],
  providers: [{ provide: APP_GUARD, useClass: AyudanteGuard }],
})
export class AyudanteModule {}
