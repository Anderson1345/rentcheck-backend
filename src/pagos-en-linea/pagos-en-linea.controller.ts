import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { PermiteAyudante } from '../ayudante/permite-ayudante';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import {
  CONFLICTOS_POR_CONCEPTO,
  INVALIDOS_POR_CONCEPTO,
} from '../pago/dto/concepto-de-pago';
import {
  EmpezarPagoEnLineaDto,
  PagoEnLineaDto,
  PagoEnLineaPorAclararDto,
  PagosEnLineaDelContratoDto,
} from './dto';
import { PagosEnLineaService } from './pagos-en-linea.service';

const UnPago = (summary: string, description: string) =>
  applyDecorators(
    ApiOperation({ summary, description }),
    ApiOkResponse({ type: PagoEnLineaDto }),
    ApiNotFoundResponse({ description: 'No existe o no es suyo.' }),
  );

@ApiTags('Pago en línea de prueba')
@Controller('inquilino')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class PagosEnLineaInquilinoController {
  constructor(private readonly pagos: PagosEnLineaService) {}

  @Post('contratos/:id/pago-en-linea')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Empezar un pago en línea de prueba',
    description:
      'No mueve plata. Di qué se paga (un mes, una cuota, un cobro de un arreglo o el saldo de antes): el valor lo pone el servidor, es exactamente lo que falta y no hay pagos parciales. Abre `direccion_para_pagar` en el navegador antes de `vence_en` (30 minutos) y después consulta `GET /inquilino/pagos-en-linea/:id`. Al aprobarse queda un pago APROBADO con `es_de_prueba: true`, sin que nadie lo revise.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'La misma clave con el mismo contenido devuelve el mismo pago con `Idempotent-Replayed: true`. En la página de prueba la dirección viene nueva y la anterior deja de servir.',
  })
  @ApiCreatedResponse({ type: PagoEnLineaDto })
  @ApiBadRequestResponse({
    description: `VALIDACION, PERIODO_INVALIDO, ${INVALIDOS_POR_CONCEPTO} o IDEMPOTENCY_KEY_INVALIDA.`,
  })
  @ApiNotFoundResponse({
    description: 'Contrato ajeno, sin vincular, cancelado o inexistente.',
  })
  @ApiConflictResponse({
    description: `PAGO_EN_LINEA_NO_DISPONIBLE (apagado en el servidor o por quien arrienda), PAGO_EN_LINEA_EN_CURSO (ya hay uno sin terminar de lo mismo), PAGO_POR_REVISAR (ya reportaste un pago de lo mismo; \`detalles.pago_id\`) y los mismos de \`POST /pagos\`: CONTRATO_NO_ACTIVO, PERIODO_YA_PAGADO, SIN_PERIODOS_PENDIENTES, SOLICITUD_EN_PROCESO, ${CONFLICTOS_POR_CONCEPTO}.`,
  })
  @ApiUnprocessableEntityResponse({
    description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
  })
  async empezar(
    @Param('id', ParseIdPipe) contratoId: string,
    @Body() dto: EmpezarPagoEnLineaDto,
    @InquilinoActual() inquilinoId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<PagoEnLineaDto> {
    const { valor, repetido } = await this.pagos.empezar(
      contratoId,
      inquilinoId,
      dto,
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return valor;
  }

  @Get('contratos/:id/pago-en-linea')
  @ApiOperation({
    summary: 'Si se puede pagar en línea en un arriendo, y sus pagos en línea',
    description:
      'Los que traen `por_aclarar` se aprobaron o se devolvieron y no se pudieron aplicar: también los ve quien arrienda.',
  })
  @ApiOkResponse({ type: PagosEnLineaDelContratoDto })
  @ApiNotFoundResponse({
    description: 'Contrato ajeno, sin vincular, cancelado o inexistente.',
  })
  delContrato(
    @Param('id', ParseIdPipe) contratoId: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<PagosEnLineaDelContratoDto> {
    return this.pagos.delContrato(contratoId, inquilinoId);
  }

  @Get('pagos-en-linea/:id')
  @UnPago(
    'Cómo va un pago en línea de prueba',
    'Si no ha terminado, el servidor le pregunta a la pasarela (como mucho cada 10 segundos). Consulta cada pocos segundos hasta que `estado` no sea CREADO ni EN_PROCESO.',
  )
  ver(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<PagoEnLineaDto> {
    return this.pagos.ver(id, inquilinoId);
  }

  @Post('pagos-en-linea/:id/cancelar')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @UnPago(
    'Cancelar un pago en línea que no ha empezado',
    'Queda VENCIDO con `cancelado: true`. Repetirlo no cambia nada.',
  )
  @ApiConflictResponse({
    description: 'PAGO_EN_LINEA_NO_SE_CANCELA: ya empezó o ya terminó.',
  })
  @ApiServiceUnavailableResponse({
    description:
      'PASARELA_SIN_RESPUESTA: no se pudo comprobar si ya empezó; no cambia nada.',
  })
  cancelar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<PagoEnLineaDto> {
    return this.pagos.cancelar(id, inquilinoId);
  }
}

@ApiTags('Pago en línea de prueba')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class PagosEnLineaArrendadorController {
  constructor(private readonly pagos: PagosEnLineaService) {}

  @PermiteAyudante('PAGOS')
  @Get(':id/pagos-en-linea/por-aclarar')
  @ApiOperation({
    summary: 'Pagos en línea de prueba que quedaron por aclarar',
    description:
      'Se aprobaron y no se pudieron aplicar, o se devolvieron después de un paz y salvo. Los que sí se aplicaron son pagos como los demás, con `es_de_prueba: true`.',
  })
  @ApiOkResponse({ type: PagoEnLineaPorAclararDto, isArray: true })
  @ApiNotFoundResponse({ description: 'Contrato ajeno o inexistente.' })
  porAclarar(
    @Param('id', ParseIdPipe) contratoId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<PagoEnLineaPorAclararDto[]> {
    return this.pagos.porAclarar(contratoId, arrendadorId);
  }
}
