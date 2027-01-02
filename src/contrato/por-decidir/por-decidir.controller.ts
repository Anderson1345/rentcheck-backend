import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PermiteAyudante } from '../../ayudante/permite-ayudante';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import { ContratoPorDecidirDto } from './por-decidir.dto';
import { PorDecidirService } from './por-decidir.service';

/** Va antes de `ContratoController` en el módulo: si no, `:id` se queda con la ruta. */
@ApiTags('Contratos')
@Controller('contratos/por-decidir')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class PorDecidirController {
  constructor(private readonly porDecidir: PorDecidirService) {}

  @PermiteAyudante('CONTRATOS')
  @Get()
  @ApiOperation({
    summary: 'Contratos cerca de su fin sin nada decidido',
    description:
      'Activos, sin aviso de no seguir, desde 150 días antes del fin y ordenados por la fecha límite para avisar. Pasada esa fecha siguen saliendo.',
  })
  @ApiOkResponse({ type: [ContratoPorDecidirDto] })
  listar(
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ContratoPorDecidirDto[]> {
    return this.porDecidir.listar(arrendadorId);
  }
}
