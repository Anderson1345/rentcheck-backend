import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { TareasSecretGuard } from '../interno/tareas-secret.guard';
import {
  ListarReportesQueryDto,
  ReporteResuelto,
  ReportesPorRevisar,
  ResolverReporteDto,
} from './dto/revision.dto';
import { RevisionService } from './revision.service';

/**
 * La persona que revisa los reportes (BK3 H3). Sin JWT: con el mismo `X-Tareas-Secret` de las tareas diarias, y fuera de
 * Swagger. Con el portal apagado sigue sirviendo: puede ser justo la razón para apagarlo.
 */
@ApiExcludeController()
@Controller('interno/reportes')
@UseGuards(TareasSecretGuard)
@Throttle({ default: { limit: 30, ttl: 60000 } })
export class RevisionController {
  constructor(private readonly revision: RevisionService) {}

  /** `?estado=` para ver los ya revisados. */
  @Get()
  listar(
    @Query() { estado }: ListarReportesQueryDto,
  ): Promise<ReportesPorRevisar> {
    return this.revision.listar(estado);
  }

  @Post(':id/resolver')
  @HttpCode(HttpStatus.OK)
  resolver(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: ResolverReporteDto,
  ): Promise<ReporteResuelto> {
    return this.revision.resolver(id, dto);
  }
}
