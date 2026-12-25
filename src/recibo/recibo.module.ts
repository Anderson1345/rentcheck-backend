import { Module } from '@nestjs/common';
import { AlmacenamientoModule } from '../almacenamiento/almacenamiento.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import {
  PazYSalvoController,
  PazYSalvoInquilinoController,
} from './paz-y-salvo.controller';
import { AnulacionPazYSalvoService } from './anulacion-paz-y-salvo.service';
import { HojaEmpresaService } from './hoja-empresa.service';
import { PazYSalvoService } from './paz-y-salvo.service';
import {
  ReciboContratoController,
  ReciboController,
  ReciboInquilinoController,
} from './recibo.controller';
import { ReciboService } from './recibo.service';
import { VerificacionController } from './verificacion.controller';

@Module({
  imports: [AuthModule, AlmacenamientoModule],
  controllers: [
    ReciboController,
    ReciboContratoController,
    ReciboInquilinoController,
    PazYSalvoController,
    PazYSalvoInquilinoController,
    VerificacionController,
  ],
  providers: [
    ReciboService,
    PazYSalvoService,
    AnulacionPazYSalvoService,
    HojaEmpresaService,
    PrismaService,
  ],
  exports: [ReciboService, PazYSalvoService],
})
export class ReciboModule {}
