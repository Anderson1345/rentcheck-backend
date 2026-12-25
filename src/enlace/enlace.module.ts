import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { IdempotenciaModule } from '../idempotencia/idempotencia.module';
import { ReciboModule } from '../recibo/recibo.module';
import { EnlaceController } from './enlace.controller';
import { EnlaceService } from './enlace.service';
import { PaginaEnlaceController } from './pagina-enlace.controller';
import { PaginaEnlaceService } from './pagina-enlace.service';

@Module({
  imports: [AuthModule, AlmacenamientoModule, IdempotenciaModule, ReciboModule],
  controllers: [EnlaceController, PaginaEnlaceController],
  providers: [EnlaceService, PaginaEnlaceService],
})
export class EnlaceModule {}
