import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { ReciboModule } from '../recibo/recibo.module';
import {
  CONFIGURACION_PAGO_EN_LINEA,
  leerConfiguracionPagoEnLinea,
} from './configuracion';
import { EventoPagoService } from './evento.service';
import { PaginaDePruebaService } from './pagina-de-prueba.service';
import {
  PagosEnLineaArrendadorController,
  PagosEnLineaInquilinoController,
} from './pagos-en-linea.controller';
import { PagosEnLineaService } from './pagos-en-linea.service';
import {
  EventoPagoController,
  PaginaDePruebaController,
} from './publico.controller';
import { ResolverIntentoService } from './resolver-intento.service';

/** Pago en línea de prueba: aquí no se mueve plata (BK4 J6). Una configuración inválida impide el arranque. */
@Module({
  imports: [AuthModule, IdempotenciaModule, ReciboModule],
  controllers: [
    PagosEnLineaInquilinoController,
    PagosEnLineaArrendadorController,
    PaginaDePruebaController,
    EventoPagoController,
  ],
  providers: [
    {
      provide: CONFIGURACION_PAGO_EN_LINEA,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        leerConfiguracionPagoEnLinea(
          Object.fromEntries(
            [
              'PAGOS_EN_LINEA',
              'WOMPI_LLAVE_PUBLICA',
              'WOMPI_LLAVE_PRIVADA',
              'WOMPI_SECRETO_EVENTOS',
              'WOMPI_SECRETO_INTEGRIDAD',
            ].map((variable) => [variable, config.get<string>(variable)]),
          ),
        ),
    },
    PagosEnLineaService,
    ResolverIntentoService,
    PaginaDePruebaService,
    EventoPagoService,
  ],
  exports: [PagosEnLineaService],
})
export class PagosEnLineaModule {}
