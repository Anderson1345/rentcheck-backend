import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { RolSolicitante } from '@prisma/client';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import type { Quien } from '../servicio/factura-servicio.service';
import {
  AceptarCierreDto,
  CierreMesDto,
  HistoriaPdfQueryDto,
  HistoriaQueryDto,
  PaginaHistoriaDto,
  PaginaHistoriaUnidadDto,
} from './dto/historia.dto';
import { DocumentosHistoriaService } from './documentos-historia.service';
import { CierreService } from './cierre.service';
import { HistoriaService } from './historia.service';

const ApiPdf = (summary: string) =>
  applyDecorators(
    ApiOperation({
      summary,
      description:
        'Se hace al pedirlo y no se guarda. Dice que es un resumen y que no reemplaza los documentos.',
    }),
    ApiProduces('application/pdf'),
    ApiOkResponse({ schema: { type: 'string', format: 'binary' } }),
  );
const ApiHistoria = () =>
  applyDecorators(
    ApiOperation({
      summary: 'La historia del arriendo, de lo más nuevo a lo más viejo',
      description:
        'Lo de antes del registro sale con `reconstruido: true`, sin decir quién ni a qué hora. Los meses seguidos pagados a tiempo salen en una sola entrada.',
    }),
    ApiOkResponse({ type: PaginaHistoriaDto }),
    ApiBadRequestResponse({
      description: 'VALIDACION: grupo, límite o cursor.',
    }),
  );
const ApiMes = () => ApiParam({ name: 'mes', example: '2026-11' });
const ERRORES_DEL_MES =
  'VALIDACION, MES_SIN_TERMINAR o MES_FUERA_DEL_CONTRATO.';
const ApiVerCierre = () =>
  applyDecorators(
    ApiMes(),
    ApiOperation({
      summary: 'El resumen de un mes que ya terminó',
      description:
        'Arriendo, servicios, arreglos y desacuerdos con su respaldo. No cerrar un mes no bloquea nada.',
    }),
    ApiOkResponse({ type: CierreMesDto }),
    ApiBadRequestResponse({ description: ERRORES_DEL_MES }),
  );
const ApiAceptarCierre = () =>
  applyDecorators(
    HttpCode(HttpStatus.OK),
    ApiMes(),
    ApiOperation({
      summary: 'Estoy de acuerdo con el resumen que vi',
      description:
        'Si algo del mes cambia después, el cierre lo dice. Repetirlo no agrega nada.',
    }),
    ApiOkResponse({ type: CierreMesDto }),
    ApiBadRequestResponse({ description: ERRORES_DEL_MES }),
    ApiConflictResponse({
      description: 'CIERRE_CAMBIO: hay que volver a verlo.',
    }),
  );

const arrendador = (id: string): Quien => ({
  rol: RolSolicitante.ARRENDADOR,
  id,
});
const inquilino = (id: string): Quien => ({
  rol: RolSolicitante.INQUILINO,
  id,
});

@ApiTags('Historia')
@Controller('inmuebles/:inmuebleId/unidades/:unidadId')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class HistoriaUnidadController {
  constructor(private readonly historia: HistoriaService) {}

  @Get('historia')
  @ApiOperation({
    summary: 'La historia de un lugar: todos sus arriendos y su ficha',
    description:
      'De lo más nuevo a lo más viejo, con las mismas reglas de la historia de un arriendo. Solo la ve quien arrienda.',
  })
  @ApiOkResponse({ type: PaginaHistoriaUnidadDto })
  @ApiBadRequestResponse({ description: 'VALIDACION: grupo, límite o cursor.' })
  @ApiNotFoundResponse({ description: 'Unidad inexistente o ajena.' })
  ver(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @Query() query: HistoriaQueryDto,
    @ArrendadorActual() yo: string,
  ): Promise<PaginaHistoriaUnidadDto> {
    return this.historia.paginaDeUnidad(yo, { inmuebleId, unidadId }, query);
  }
}

@ApiTags('Historia')
@Controller('contratos/:id')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: 'Contrato inexistente o ajeno.' })
export class HistoriaController {
  constructor(
    private readonly historia: HistoriaService,
    private readonly cierres: CierreService,
    private readonly documentos: DocumentosHistoriaService,
  ) {}

  @Get('historia')
  @ApiHistoria()
  ver(
    @Param('id', ParseIdPipe) id: string,
    @Query() query: HistoriaQueryDto,
    @ArrendadorActual() yo: string,
  ): Promise<PaginaHistoriaDto> {
    return this.historia.pagina(arrendador(yo), id, query);
  }

  @Get('historia/pdf')
  @ApiPdf('La historia en PDF')
  pdf(
    @Param('id', ParseIdPipe) id: string,
    @Query() { grupo }: HistoriaPdfQueryDto,
    @ArrendadorActual() yo: string,
  ): Promise<StreamableFile> {
    return this.documentos.historia(arrendador(yo), id, grupo);
  }

  @Get('meses/:mes/cierre')
  @ApiVerCierre()
  cierre(
    @Param('id', ParseIdPipe) id: string,
    @Param('mes') mes: string,
    @ArrendadorActual() yo: string,
  ): Promise<CierreMesDto> {
    return this.cierres.ver(arrendador(yo), id, mes);
  }

  @Get('meses/:mes/cierre/pdf')
  @ApiMes()
  @ApiPdf('El resumen de un mes en PDF')
  @ApiBadRequestResponse({ description: ERRORES_DEL_MES })
  cierrePdf(
    @Param('id', ParseIdPipe) id: string,
    @Param('mes') mes: string,
    @ArrendadorActual() yo: string,
  ): Promise<StreamableFile> {
    return this.documentos.cierre(arrendador(yo), id, mes);
  }

  @Post('meses/:mes/cierre/conforme')
  @ApiAceptarCierre()
  conforme(
    @Param('id', ParseIdPipe) id: string,
    @Param('mes') mes: string,
    @Body() { huella }: AceptarCierreDto,
    @ArrendadorActual() yo: string,
  ): Promise<CierreMesDto> {
    return this.cierres.aceptar(arrendador(yo), id, mes, huella);
  }
}

@ApiTags('Historia')
@Controller('inquilino/contratos/:id')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({
  description: 'Contrato inexistente, ajeno, sin vincular o cancelado.',
})
export class HistoriaInquilinoController {
  constructor(
    private readonly historia: HistoriaService,
    private readonly cierres: CierreService,
    private readonly documentos: DocumentosHistoriaService,
  ) {}

  @Get('historia')
  @ApiHistoria()
  ver(
    @Param('id', ParseIdPipe) id: string,
    @Query() query: HistoriaQueryDto,
    @InquilinoActual() yo: string,
  ): Promise<PaginaHistoriaDto> {
    return this.historia.pagina(inquilino(yo), id, query);
  }

  @Get('historia/pdf')
  @ApiPdf('La historia en PDF')
  pdf(
    @Param('id', ParseIdPipe) id: string,
    @Query() { grupo }: HistoriaPdfQueryDto,
    @InquilinoActual() yo: string,
  ): Promise<StreamableFile> {
    return this.documentos.historia(inquilino(yo), id, grupo);
  }

  @Get('meses/:mes/cierre')
  @ApiVerCierre()
  cierre(
    @Param('id', ParseIdPipe) id: string,
    @Param('mes') mes: string,
    @InquilinoActual() yo: string,
  ): Promise<CierreMesDto> {
    return this.cierres.ver(inquilino(yo), id, mes);
  }

  @Get('meses/:mes/cierre/pdf')
  @ApiMes()
  @ApiPdf('El resumen de un mes en PDF')
  @ApiBadRequestResponse({ description: ERRORES_DEL_MES })
  cierrePdf(
    @Param('id', ParseIdPipe) id: string,
    @Param('mes') mes: string,
    @InquilinoActual() yo: string,
  ): Promise<StreamableFile> {
    return this.documentos.cierre(inquilino(yo), id, mes);
  }

  @Post('meses/:mes/cierre/conforme')
  @ApiAceptarCierre()
  conforme(
    @Param('id', ParseIdPipe) id: string,
    @Param('mes') mes: string,
    @Body() { huella }: AceptarCierreDto,
    @InquilinoActual() yo: string,
  ): Promise<CierreMesDto> {
    return this.cierres.aceptar(inquilino(yo), id, mes, huella);
  }
}
