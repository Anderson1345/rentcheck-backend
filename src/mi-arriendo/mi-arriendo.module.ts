import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { ContratoModule } from '../contrato/contrato.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { PrismaService } from '../prisma/prisma.service';
import { ReciboModule } from '../recibo/recibo.module';
import { InvitacionController } from './invitacion.controller';
import { InvitacionService } from './invitacion.service';
import { MiArriendoController } from './mi-arriendo.controller';
import { MiArriendoService } from './mi-arriendo.service';
import { PaginaInvitacionController } from './pagina-invitacion.controller';
import { PaginaInvitacionService } from './pagina-invitacion.service';

/** Anotaciones de quien vive en arriendo y cómo pasan a un contrato (BK2 G7). */
@Module({
  imports: [
    AuthModule,
    AlmacenamientoModule,
    IdempotenciaModule,
    ContratoModule,
    ReciboModule,
  ],
  controllers: [
    MiArriendoController,
    InvitacionController,
    PaginaInvitacionController,
  ],
  providers: [
    MiArriendoService,
    InvitacionService,
    PaginaInvitacionService,
    PrismaService,
  ],
})
export class MiArriendoModule {}
