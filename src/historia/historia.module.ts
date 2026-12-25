import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { ServicioModule } from '../servicio/servicio.module';
import { CierreService } from './cierre.service';
import { DocumentosHistoriaService } from './documentos-historia.service';
import {
  HistoriaController,
  HistoriaInquilinoController,
} from './historia.controller';
import { HistoriaService } from './historia.service';

@Module({
  imports: [AuthModule, ServicioModule],
  controllers: [HistoriaController, HistoriaInquilinoController],
  providers: [
    HistoriaService,
    CierreService,
    DocumentosHistoriaService,
    PrismaService,
  ],
})
export class HistoriaModule {}
