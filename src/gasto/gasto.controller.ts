import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import type { ArchivosPorCampo } from '../common/interceptor-archivos';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import {
  ApiAnioInvalido,
  ApiAnotarGasto,
  ApiCorregirGasto,
  ApiDescarga,
} from './api-gasto';
import {
  AnioQueryDto,
  AnotarGastoDto,
  AnularGastoDto,
  CorregirGastoDto,
  GastoDetalleDto,
  GastosQueryDto,
  PaginaGastosDto,
} from './dto/gasto.dto';
import { ResumenGastosDto } from './dto/resumen.dto';
import { GastoService } from './gasto.service';
import { ResumenGastoService } from './resumen-gasto.service';

/** Lo que gasta quien arrienda (BK4 J2). Nadie más lo ve. */
@ApiTags('Gastos')
@Controller('gastos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class GastoController {
  constructor(
    private readonly gastos: GastoService,
    private readonly resumenes: ResumenGastoService,
  ) {}

  @Post()
  @ApiAnotarGasto()
  async anotar(
    @ArrendadorActual() yo: string,
    @Body() dto: AnotarGastoDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<GastoDetalleDto> {
    const { valor, repetido } = await this.gastos.anotar(
      yo,
      dto,
      archivos?.archivo?.[0],
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return valor;
  }

  @Get()
  @ApiOperation({
    summary: 'Los gastos de un año, del más nuevo al más viejo',
    description:
      'También los anulados. Los arreglos que se suman solos no salen aquí: están en el resumen.',
  })
  @ApiOkResponse({ type: PaginaGastosDto })
  @ApiBadRequestResponse({ description: 'VALIDACION: año, límite o cursor.' })
  @ApiNotFoundResponse({ description: 'El inmueble no existe o no es suyo.' })
  listar(
    @ArrendadorActual() yo: string,
    @Query() query: GastosQueryDto,
  ): Promise<PaginaGastosDto> {
    return this.gastos.listar(yo, query);
  }

  // Antes de `:id`.
  @Get('resumen')
  @ApiOperation({
    summary: 'El resumen del año: recibido, gastado y lo que quedó',
    description:
      'Lo recibido es lo mismo de Ingresos. Lo gastado son los gastos sin anular más los arreglos resueltos con costo. Lo que pagó quien vive ahí por un arreglo ya está en lo recibido; lo que se le descuenta del arriendo se resta del costo. Ningún peso se cuenta dos veces.',
  })
  @ApiOkResponse({ type: ResumenGastosDto })
  @ApiAnioInvalido()
  resumen(
    @ArrendadorActual() yo: string,
    @Query() { anio }: AnioQueryDto,
  ): Promise<ResumenGastosDto> {
    return this.resumenes.ver(yo, anio);
  }

  @Get('resumen/pdf')
  @ApiDescarga(
    'El año en PDF',
    'application/pdf',
    'Dice que es un resumen de lo anotado y que no es una declaración de impuestos.',
  )
  pdf(
    @ArrendadorActual() yo: string,
    @Query() { anio }: AnioQueryDto,
  ): Promise<StreamableFile> {
    return this.resumenes.pdf(yo, anio);
  }

  @Get('resumen/csv')
  @ApiDescarga(
    'El año en CSV, para una hoja de cálculo',
    'text/csv',
    'UTF-8 con punto y coma, valores en pesos y una fila de total al final.',
  )
  csv(
    @ArrendadorActual() yo: string,
    @Query() { anio }: AnioQueryDto,
  ): Promise<StreamableFile> {
    return this.resumenes.csv(yo, anio);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Un gasto, con su foto o PDF' })
  @ApiOkResponse({ type: GastoDetalleDto })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<GastoDetalleDto> {
    return this.gastos.ver(id, yo);
  }

  @Patch(':id')
  @ApiCorregirGasto()
  corregir(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Body() dto: CorregirGastoDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
  ): Promise<GastoDetalleDto> {
    return this.gastos.corregir(id, yo, dto, archivos?.archivo?.[0]);
  }

  @Post(':id/anular')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Anular un gasto',
    description: 'No se borra: deja de sumar y se sigue viendo. No se deshace.',
  })
  @ApiOkResponse({ type: GastoDetalleDto })
  @ApiBadRequestResponse({ description: 'VALIDACION: falta el motivo.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  @ApiConflictResponse({ description: 'GASTO_ANULADO: ya lo estaba.' })
  anular(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Body() { motivo }: AnularGastoDto,
  ): Promise<GastoDetalleDto> {
    return this.gastos.anular(id, yo, motivo);
  }
}
