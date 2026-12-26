import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { CodigoDeAnuncioPipe } from './codigo-anuncio.pipe';
import { AnuncioGuardadoDto, SiEstaGuardadoDto } from './dto/portal.dto';
import { GuardadosService, MAXIMO_GUARDADOS } from './guardados.service';
import { PortalActivoGuard } from './portal-activo';

@ApiTags('Portal')
@Controller('inquilino/guardados')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class GuardadosController {
  constructor(private readonly guardados: GuardadosService) {}

  @Get()
  @ApiOperation({
    summary: 'Los anuncios que guardé, el último primero',
    description:
      'Uno que ya no se ve sigue en la lista, con `aviso` y sin `anuncio`.',
  })
  @ApiOkResponse({ type: [AnuncioGuardadoDto] })
  listar(
    @InquilinoActual() inquilinoId: string,
  ): Promise<AnuncioGuardadoDto[]> {
    return this.guardados.listar(inquilinoId);
  }

  @Post(':codigo')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Guardar un anuncio',
    description: 'Guardarlo dos veces no hace nada.',
  })
  @ApiOkResponse({ type: SiEstaGuardadoDto })
  @ApiNotFoundResponse({
    description: 'NO_ENCONTRADO: no existe o ya no se ve.',
  })
  @ApiConflictResponse({
    description: `MAXIMO_DE_GUARDADOS: hasta ${MAXIMO_GUARDADOS} (\`detalles.maximo\`).`,
  })
  async guardar(
    @Param('codigo', CodigoDeAnuncioPipe) codigo: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<SiEstaGuardadoDto> {
    await this.guardados.guardar(inquilinoId, codigo);
    return { codigo, guardado: true };
  }

  @Delete(':codigo')
  @ApiOperation({
    summary: 'Quitar un anuncio de los guardados',
    description: 'Quitar uno que no estaba no hace nada.',
  })
  @ApiOkResponse({ type: SiEstaGuardadoDto })
  async quitar(
    @Param('codigo', CodigoDeAnuncioPipe) codigo: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<SiEstaGuardadoDto> {
    await this.guardados.quitar(inquilinoId, codigo);
    return { codigo, guardado: false };
  }
}
