import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { IaModule } from '../ia/ia.module';
import { AsistenteController } from './asistente.controller';
import { AsistenteService } from './asistente.service';
import { HerramientasAsistenteModule } from './herramientas/herramientas-asistente.module';

/**
 * Asistente de chat (D-35): `POST /asistente/mensaje`. Usa `IaService` (apagado por defecto) y las
 * herramientas de solo lectura por rol. Sin tablas ni estado en el servidor.
 */
@Module({
  imports: [AuthModule, IaModule, HerramientasAsistenteModule],
  controllers: [AsistenteController],
  providers: [AsistenteService],
})
export class AsistenteModule {}
