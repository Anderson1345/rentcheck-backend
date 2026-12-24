import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { HechosQueryDto, PaginaHechosDto } from './dto/hechos.dto';
import { HechoService } from './hecho.service';

const DESCRIPCION =
  'Qué cambió, quién lo hizo, cuándo y cómo estaba antes, del más nuevo al más viejo y por cursor. Solo desde que existe el registro: lo anterior no aparece.';

@ApiTags('Hechos')
@Controller('contratos/:id/hechos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class HechoController {
  constructor(private readonly hechos: HechoService) {}

  @Get()
  @ApiOperation({
    summary: 'Hechos de un contrato (arrendador)',
    description: DESCRIPCION,
  })
  @ApiOkResponse({ type: PaginaHechosDto })
  @ApiBadRequestResponse({ description: 'VALIDACION: límite o cursor.' })
  @ApiNotFoundResponse({ description: 'Contrato inexistente o ajeno.' })
  listar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
    @Query() query: HechosQueryDto,
  ): Promise<PaginaHechosDto> {
    return this.hechos.deArrendador(id, arrendadorId, query);
  }
}

@ApiTags('Hechos')
@Controller('inquilino/contratos/:id/hechos')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class HechoInquilinoController {
  constructor(private readonly hechos: HechoService) {}

  @Get()
  @ApiOperation({
    summary: 'Hechos de un contrato (inquilino)',
    description: `${DESCRIPCION} No trae lo que solo es del arrendador (correcciones antes de vincular y códigos generados de nuevo).`,
  })
  @ApiOkResponse({ type: PaginaHechosDto })
  @ApiBadRequestResponse({ description: 'VALIDACION: límite o cursor.' })
  @ApiNotFoundResponse({
    description: 'Contrato inexistente, ajeno, sin vincular o cancelado.',
  })
  listar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
    @Query() query: HechosQueryDto,
  ): Promise<PaginaHechosDto> {
    return this.hechos.deInquilino(id, inquilinoId, query);
  }
}
