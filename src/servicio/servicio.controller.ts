import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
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
import { RolSolicitante } from '@prisma/client';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import type { ArchivosPorCampo } from '../common/interceptor-archivos';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { AlDiaService } from './al-dia.service';
import { mesDeTexto, primerDiaDe } from './al-dia.util';
import { ApiPagarFactura, ApiSubirFactura, archivosDe } from './api-factura';
import {
  AlDiaDto,
  AnularFacturaDto,
  ConfigurarServiciosDto,
  FacturaServicioDto,
  MesQueryDto,
  PagarFacturaDto,
  ServiciosDeUnidadDto,
  SubirFacturaDto,
} from './dto/servicio.dto';
import { FacturaServicioService, Quien } from './factura-servicio.service';
import { ServicioUnidadService } from './servicio-unidad.service';

const arrendador = (id: string): Quien => ({
  rol: RolSolicitante.ARRENDADOR,
  id,
});

/** Servicios, facturas y el tablero del mes, para quien arrienda (BK1 F9). */
@ApiTags('Servicios')
@Controller()
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: 'No existe o es de otra persona.' })
export class ServicioController {
  constructor(
    private readonly servicios: ServicioUnidadService,
    private readonly facturas: FacturaServicioService,
    private readonly alDia: AlDiaService,
  ) {}

  @Get('inmuebles/:inmuebleId/servicios')
  @ApiOperation({
    summary: 'Quién paga cada servicio en todas las unidades del inmueble',
    description:
      'Cada una, igual que en `GET /inmuebles/:inmuebleId/unidades/:unidadId/servicios`.',
  })
  @ApiOkResponse({ type: [ServiciosDeUnidadDto] })
  delInmueble(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ServiciosDeUnidadDto[]> {
    return this.servicios.delInmueble(inmuebleId, arrendadorId);
  }

  @Get('inmuebles/:inmuebleId/unidades/:unidadId/servicios')
  @ApiOperation({ summary: 'Quién paga cada servicio de la unidad' })
  @ApiOkResponse({ type: ServiciosDeUnidadDto })
  ver(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ServiciosDeUnidadDto> {
    return this.servicios.ver({ inmuebleId, unidadId, arrendadorId });
  }

  @Post('inmuebles/:inmuebleId/unidades/:unidadId/servicios')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Decir quién paga cada servicio',
    description:
      'Rige desde el mes que se diga (por defecto, este) hacia adelante; los meses pasados no cambian. Solo cambian los servicios que vienen. Repetir lo mismo no hace nada.',
  })
  @ApiOkResponse({ type: ServiciosDeUnidadDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, MES_PASADO o ADMINISTRACION_NO_SE_REPARTE.',
  })
  configurar(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Param('unidadId', ParseIdPipe) unidadId: string,
    @Body() dto: ConfigurarServiciosDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ServiciosDeUnidadDto> {
    return this.servicios.configurar(
      { inmuebleId, unidadId, arrendadorId },
      dto,
    );
  }

  @Get('contratos/:id/al-dia')
  @ApiOperation({
    summary: 'Qué está al día en un mes: arriendo y servicios',
    description:
      'SIN_RECIBO no es una deuda: nadie ha subido la factura. Un pago por confirmar o en desacuerdo nunca sale como PAGADO. Sin servicios configurados trae solo el arriendo.',
  })
  @ApiOkResponse({ type: AlDiaDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, MES_FUTURO o MES_FUERA_DEL_CONTRATO.',
  })
  alDiaDelMes(
    @Param('id', ParseIdPipe) id: string,
    @Query() { mes }: MesQueryDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AlDiaDto> {
    return this.alDia.delMes(arrendador(arrendadorId), id, mes);
  }

  @Post('contratos/:id/facturas-servicio')
  @ApiSubirFactura('la unidad de este arriendo')
  async subir(
    @Param('id', ParseIdPipe) contratoId: string,
    @Body() dto: SubirFacturaDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ArrendadorActual() arrendadorId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<FacturaServicioDto> {
    const { factura, reproducido } = await this.facturas.subir(
      arrendador(arrendadorId),
      { contratoId },
      dto,
      archivosDe(archivos),
      clave,
    );
    if (reproducido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return factura;
  }

  @Post('inmuebles/:inmuebleId/facturas-servicio')
  @ApiSubirFactura('todo el inmueble (compartida)')
  async subirCompartida(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Body() dto: SubirFacturaDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ArrendadorActual() arrendadorId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<FacturaServicioDto> {
    const { factura, reproducido } = await this.facturas.subir(
      arrendador(arrendadorId),
      { inmuebleId },
      dto,
      archivosDe(archivos),
      clave,
    );
    if (reproducido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return factura;
  }

  @Get('inmuebles/:inmuebleId/facturas-servicio')
  @ApiOperation({
    summary: 'Las facturas de un mes del inmueble',
    description: 'De cada unidad y compartidas. Las anuladas van al final.',
  })
  @ApiOkResponse({ type: [FacturaServicioDto] })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  listar(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Query() { mes }: MesQueryDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FacturaServicioDto[]> {
    return this.facturas.delInmueble(
      inmuebleId,
      arrendadorId,
      mes ? mesDeTexto(mes)! : primerDiaDe(hoyEnBogota()),
    );
  }

  @Post('facturas-servicio/:facturaId/pago')
  @ApiPagarFactura(
    'Si quien vive ahí ya lo había dicho sin comprobante, lo confirma.',
  )
  pagar(
    @Param('facturaId', ParseIdPipe) facturaId: string,
    @Body() dto: PagarFacturaDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FacturaServicioDto> {
    return this.facturas.pagar(
      arrendador(arrendadorId),
      facturaId,
      dto,
      archivosDe(archivos).comprobante,
    );
  }

  @Post('facturas-servicio/:facturaId/anular')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Anular una factura (no se borra)' })
  @ApiOkResponse({ type: FacturaServicioDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o MENSAJE_REQUERIDO.' })
  @ApiConflictResponse({
    description:
      'FACTURA_ANULADA, FACTURA_CUBIERTA_POR_PAZ_Y_SALVO (hay un paz y salvo completo vigente posterior a la factura) o FACTURA_CAMBIO.',
  })
  anular(
    @Param('facturaId', ParseIdPipe) facturaId: string,
    @Body() dto: AnularFacturaDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<FacturaServicioDto> {
    return this.facturas.anular(arrendador(arrendadorId), facturaId, dto);
  }
}
