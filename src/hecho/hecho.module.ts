import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { HechoController, HechoInquilinoController } from './hecho.controller';
import { HechoService } from './hecho.service';

@Module({
  imports: [AuthModule],
  controllers: [HechoController, HechoInquilinoController],
  providers: [HechoService, PrismaService],
})
export class HechoModule {}
