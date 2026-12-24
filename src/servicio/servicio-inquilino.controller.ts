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
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import type { ArchivosPorCampo } from '../common/interceptor-archivos';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { AlDiaService } from './al-dia.service';
import { ApiPagarFactura, ApiSubirFactura, archivosDe } from './api-factura';
import {
  AlDiaDto,
  AnularFacturaDto,
  FacturaServicioDto,
  MesQueryDto,
  PagarFacturaDto,
  ServiciosDeUnidadDto,
  SubirFacturaDto,
} from './dto/servicio.dto';
import { FacturaServicioService, Quien } from './factura-servicio.service';
import { ServicioUnidadService } from './servicio-unidad.service';

const inquilino = (id: string): Quien => ({
  rol: RolSolicitante.INQUILINO,
  id,
});

/** Lo mismo para quien vive ahí: solo su arriendo y sus meses (BK1 F9). */
@ApiTags('Servicios')
@Controller('inquilino/contratos/:id')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({
  description: 'No existe, es de otra persona, no está vinculado o se canceló.',
})
export class ServicioInquilinoController {
  constructor(
    private readonly servicios: ServicioUnidadService,
    private readonly facturas: FacturaServicioService,
    private readonly alDia: AlDiaService,
  ) {}

  @Get('servicios')
  @ApiOperation({ summary: 'Quién paga cada servicio de donde vivo' })
  @ApiOkResponse({ type: ServiciosDeUnidadDto })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<ServiciosDeUnidadDto> {
    return this.servicios.verDelInquilino(id, inquilinoId);
  }

  @Get('al-dia')
  @ApiOperation({
    summary: 'Qué está al día en un mes: el mismo tablero de quien arrienda',
  })
  @ApiOkResponse({ type: AlDiaDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, MES_FUTURO o MES_FUERA_DEL_CONTRATO.',
  })
  alDiaDelMes(
    @Param('id', ParseIdPipe) id: string,
    @Query() { mes }: MesQueryDto,
    @InquilinoActual() inquilinoId: string,
  ): Promise<AlDiaDto> {
    return this.alDia.delMes(inquilino(inquilinoId), id, mes);
  }

  @Post('facturas-servicio')
  @ApiSubirFactura('un servicio que me toca pagar')
  async subir(
    @Param('id', ParseIdPipe) contratoId: string,
    @Body() dto: SubirFacturaDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @InquilinoActual() inquilinoId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<FacturaServicioDto> {
    const { factura, reproducido } = await this.facturas.subir(
      inquilino(inquilinoId),
      { contratoId },
      dto,
      archivosDe(archivos),
      clave,
    );
    if (reproducido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return factura;
  }

  @Post('facturas-servicio/:facturaId/pago')
  @ApiPagarFactura(
    'Sin comprobante queda por confirmar. Después se puede agregar el comprobante con esta misma ruta.',
  )
  pagar(
    @Param('id', ParseIdPipe) contratoId: string,
    @Param('facturaId', ParseIdPipe) facturaId: string,
    @Body() dto: PagarFacturaDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @InquilinoActual() inquilinoId: string,
  ): Promise<FacturaServicioDto> {
    return this.facturas.pagar(
      inquilino(inquilinoId),
      facturaId,
      dto,
      archivosDe(archivos).comprobante,
      contratoId,
    );
  }

  @Post('facturas-servicio/:facturaId/anular')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Anular una factura que subí' })
  @ApiOkResponse({ type: FacturaServicioDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o MENSAJE_REQUERIDO.' })
  @ApiConflictResponse({
    description:
      'FACTURA_NO_SE_PUEDE_ANULAR, FACTURA_ANULADA, FACTURA_CUBIERTA_POR_PAZ_Y_SALVO (hay un paz y salvo completo vigente posterior a la factura), SERVICIO_NO_CORRESPONDE o FACTURA_CAMBIO.',
  })
  anular(
    @Param('id', ParseIdPipe) contratoId: string,
    @Param('facturaId', ParseIdPipe) facturaId: string,
    @Body() dto: AnularFacturaDto,
    @InquilinoActual() inquilinoId: string,
  ): Promise<FacturaServicioDto> {
    return this.facturas.anular(
      inquilino(inquilinoId),
      facturaId,
      dto,
      contratoId,
    );
  }
}
