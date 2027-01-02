import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  OpinionController,
  OpinionesDelLugarController,
  OpinionInquilinoController,
} from './opinion.controller';
import { OpinionService } from './opinion.service';

/** Opiniones de un arriendo que terminó (BK4 J4). */
@Module({
  imports: [AuthModule],
  controllers: [
    OpinionController,
    OpinionInquilinoController,
    OpinionesDelLugarController,
  ],
  providers: [OpinionService],
})
export class OpinionModule {}
