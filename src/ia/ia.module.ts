import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { crearCanalIa } from './crear-canal-ia';
import { UsoIaService } from './ia-uso.service';
import { ConfiguracionIa, leerConfiguracionIa } from './ia.config';
import { CANAL_IA, CONFIG_IA } from './ia.constants';
import { IaService } from './ia.service';

/**
 * Llamada segura a un modelo de IA (`IA_PROVEEDOR`: falso, groq o gemini; apagada si falta). Sin
 * controlador: otros módulos usan `IaService`. Una configuración inválida (proveedor desconocido, clave
 * faltante, `falso` en producción…) impide el arranque.
 */
@Module({
  providers: [
    {
      provide: CONFIG_IA,
      inject: [ConfigService],
      useFactory: (config: ConfigService): ConfiguracionIa =>
        leerConfiguracionIa({
          IA_PROVEEDOR: config.get<string>('IA_PROVEEDOR'),
          GROQ_API_KEY: config.get<string>('GROQ_API_KEY'),
          GEMINI_API_KEY: config.get<string>('GEMINI_API_KEY'),
          IA_MODELO_TEXTO: config.get<string>('IA_MODELO_TEXTO'),
          IA_MODELO_VISION: config.get<string>('IA_MODELO_VISION'),
          IA_TIEMPO_MAXIMO_MS: config.get<string>('IA_TIEMPO_MAXIMO_MS'),
          IA_CUOTA_USUARIO_DIA: config.get<string>('IA_CUOTA_USUARIO_DIA'),
          IA_CUOTA_GLOBAL_DIA: config.get<string>('IA_CUOTA_GLOBAL_DIA'),
          NODE_ENV: config.get<string>('NODE_ENV'),
        }),
    },
    {
      provide: CANAL_IA,
      inject: [CONFIG_IA],
      useFactory: (config: ConfiguracionIa) => crearCanalIa(config),
    },
    UsoIaService,
    IaService,
    PrismaService,
  ],
  exports: [IaService],
})
export class IaModule {}
