import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { AvisosController } from './avisos.controller';
import { AvisosService } from './avisos.service';
import { CANAL_PUSH } from './canal-push.interface';
import { crearCanalPush } from './canales';
import { DespacharDespuesInterceptor } from './despachar-despues.interceptor';
import { DespachoService } from './despacho.service';
import { leerConfiguracionPush } from './push.config';

/** Avisos al celular (`PUSH_PROVEEDOR`: desactivado, falso o expo). Una configuración inválida impide el arranque. */
@Module({
  imports: [AuthModule],
  controllers: [AvisosController],
  providers: [
    {
      provide: CANAL_PUSH,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        crearCanalPush(
          leerConfiguracionPush({
            PUSH_PROVEEDOR: config.get<string>('PUSH_PROVEEDOR'),
            EXPO_ACCESS_TOKEN: config.get<string>('EXPO_ACCESS_TOKEN'),
            NODE_ENV: config.get<string>('NODE_ENV'),
          }),
        ),
    },
    { provide: APP_INTERCEPTOR, useClass: DespacharDespuesInterceptor },
    AvisosService,
    DespachoService,
    PrismaService,
  ],
  exports: [DespachoService],
})
export class PushModule {}
