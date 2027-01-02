import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AlertaModule } from './alerta/alerta.module';
import { InternoModule } from './interno/interno.module';
import { PrismaModule } from './prisma/prisma.module';
import { ArrendadorModule } from './arrendador/arrendador.module';
import { InmuebleModule } from './inmueble/inmueble.module';
import { InquilinoModule } from './inquilino/inquilino.module';
import { ContratoModule } from './contrato/contrato.module';
import { PagoModule } from './pago/pago.module';
import { ReciboModule } from './recibo/recibo.module';
import { HechoModule } from './hecho/hecho.module';
import { EnlaceModule } from './enlace/enlace.module';
import { LegalModule } from './legal/legal.module';
import { CuentaModule } from './cuenta/cuenta.module';
import { PushModule } from './push/push.module';
import { HistoriaModule } from './historia/historia.module';
import { ServicioModule } from './servicio/servicio.module';
import { AcuerdoModule } from './acuerdo/acuerdo.module';
import { EntregaModule } from './entrega/entrega.module';
import { ExpedienteModule } from './expediente/expediente.module';
import { MiArriendoModule } from './mi-arriendo/mi-arriendo.module';
import { FotoInventarioModule } from './foto-inventario/foto-inventario.module';
import { SolicitudMantenimientoModule } from './solicitud-mantenimiento/solicitud-mantenimiento.module';
import { InquilinoPanelModule } from './inquilino-panel/inquilino-panel.module';
import { AlmacenamientoModule } from './almacenamiento/almacenamiento.module';
import { IaModule } from './ia/ia.module';
import { AsistenteModule } from './asistente/asistente.module';
import { TopeCanonModule } from './tope-canon/tope-canon.module';
import { PrecioSugeridoModule } from './precio-sugerido/precio-sugerido.module';
import { AnuncioModule } from './anuncio/anuncio.module';
import { PortalModule } from './portal/portal.module';
import { ConversacionModule } from './conversacion/conversacion.module';
import { ReporteModule } from './reporte/reporte.module';
import { GastoModule } from './gasto/gasto.module';
import { AyudanteModule } from './ayudante/ayudante.module';
import { OpinionModule } from './opinion/opinion.module';
import { HistorialCompartidoModule } from './historial-compartido/historial-compartido.module';
import { PagosEnLineaModule } from './pagos-en-linea/pagos-en-linea.module';

@Module({
  imports: [
    PrismaModule,
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
    AuthModule,
    ArrendadorModule,
    AlertaModule,
    InternoModule,
    InmuebleModule,
    InquilinoModule,
    ContratoModule,
    PagoModule,
    ReciboModule,
    HechoModule,
    EnlaceModule,
    LegalModule,
    CuentaModule,
    PushModule,
    ServicioModule,
    HistoriaModule,
    FotoInventarioModule,
    AcuerdoModule,
    EntregaModule,
    ExpedienteModule,
    MiArriendoModule,
    SolicitudMantenimientoModule,
    InquilinoPanelModule,
    AlmacenamientoModule,
    IaModule,
    AsistenteModule,
    TopeCanonModule,
    PrecioSugeridoModule,
    AnuncioModule,
    PortalModule,
    ConversacionModule,
    ReporteModule,
    GastoModule,
    AyudanteModule,
    OpinionModule,
    HistorialCompartidoModule,
    PagosEnLineaModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
