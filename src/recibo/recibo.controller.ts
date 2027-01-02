import {
  applyDecorators,
  Controller,
  Get,
  Param,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { PermiteAyudante } from '../ayudante/permite-ayudante';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import {
  PagoConReciboDto,
  ReciboRespuestaDto,
} from './dto/recibo-respuesta.dto';
import { ReciboService } from './recibo.service';

const SIN_SESION = 'Falta el token, está vencido o no es del rol esperado.';

const ApiReciboAnulado = (rol: string) =>
  applyDecorators(
    ApiOperation({
      summary: `Recibo de un pago anulado, marcado «ANULADO» (${rol})`,
      description:
        'Se arma al pedirlo, con el número y el código del original, y no se guarda. El original y su huella no cambian.',
    }),
    ApiProduces('application/pdf'),
    ApiOkResponse({ schema: { type: 'string', format: 'binary' } }),
    ApiUnauthorizedResponse({ description: SIN_SESION }),
    ApiNotFoundResponse({
      description: 'El pago no existe, no es tuyo o nunca tuvo recibo.',
    }),
    ApiConflictResponse({ description: 'PAGO_NO_ANULADO.' }),
  );

/** Recibo de un pago aprobado, para el arrendador dueño del pago. */
@ApiTags('Recibos')
@Controller('pagos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ReciboController {
  constructor(private readonly recibos: ReciboService) {}

  @PermiteAyudante('PAGOS')
  @Get(':id/recibo')
  @ApiOperation({
    summary: 'Recibo en PDF de un pago aprobado (arrendador)',
    description:
      'Devuelve el recibo del pago con su número consecutivo (R-000123), la huella SHA-256 del PDF, la URL firmada y temporal para descargarlo y el enlace público de verificación (el del código QR). Si el pago está aprobado y todavía no tiene recibo (aprobado antes de los recibos, o la generación falló), se crea en este momento; pedirlo de nuevo devuelve el mismo.',
  })
  @ApiOkResponse({
    type: ReciboRespuestaDto,
    description: 'El recibo del pago.',
  })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description: 'El pago no existe o no pertenece al arrendador autenticado.',
  })
  @ApiConflictResponse({
    description: 'PAGO_NO_APROBADO: solo los pagos aprobados tienen recibo.',
  })
  obtener(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.recibos.reciboDeArrendador(id, arrendadorId);
  }

  @PermiteAyudante('PAGOS')
  @Get(':id/recibo/anulado/pdf')
  @ApiReciboAnulado('arrendador')
  anulado(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<StreamableFile> {
    return this.recibos.anuladoDeArrendador(id, arrendadorId);
  }
}

/** Recibos de los pagos aprobados de un contrato, para su arrendador (IA2-BV5, G-13). */
@ApiTags('Recibos')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ReciboContratoController {
  constructor(private readonly recibos: ReciboService) {}

  @PermiteAyudante('PAGOS')
  @Get(':id/recibos')
  @ApiOperation({
    summary: 'Pagos aprobados de un contrato con su recibo (arrendador)',
    description:
      'La misma forma de GET /inquilino/contratos/:id/recibos: solo los pagos APROBADOS, del más reciente al más antiguo. `recibo` es null mientras no se haya emitido; listar no emite ninguno (se emite con GET /pagos/:id/recibo).',
  })
  @ApiOkResponse({
    type: PagoConReciboDto,
    isArray: true,
    description: 'Pagos aprobados y su recibo (o null).',
  })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description: 'El contrato no existe o no pertenece al arrendador.',
  })
  listar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.recibos.recibosDelArrendador(arrendadorId, id);
  }
}

/** Recibos de los pagos aprobados de un contrato vinculado al inquilino. */
@ApiTags('Recibos')
@Controller('inquilino')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class ReciboInquilinoController {
  constructor(private readonly recibos: ReciboService) {}

  @Get('contratos/:id/recibos')
  @ApiOperation({
    summary: 'Pagos aprobados de un contrato con su recibo (inquilino)',
    description:
      'Solo los pagos APROBADOS del contrato, del más reciente al más antiguo. `recibo` es null mientras no se haya emitido; se emite con GET /inquilino/contratos/:id/pagos/:pagoId/recibo.',
  })
  @ApiOkResponse({
    type: PagoConReciboDto,
    isArray: true,
    description: 'Pagos aprobados y su recibo (o null).',
  })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description:
      'El contrato no existe, es de otro inquilino, no está vinculado o está cancelado.',
  })
  listar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.recibos.recibosDelInquilino(inquilinoId, id);
  }

  @Get('contratos/:id/pagos/:pagoId/recibo')
  @ApiOperation({
    summary: 'Recibo en PDF de un pago aprobado (inquilino)',
    description:
      'Devuelve el recibo del pago (número, huella SHA-256, URL firmada y temporal, enlace de verificación). Si todavía no existe, lo crea; pedirlo de nuevo devuelve el mismo.',
  })
  @ApiOkResponse({
    type: ReciboRespuestaDto,
    description: 'El recibo del pago.',
  })
  @ApiUnauthorizedResponse({ description: SIN_SESION })
  @ApiNotFoundResponse({
    description:
      'El contrato o el pago no existen, o no son del inquilino autenticado.',
  })
  @ApiConflictResponse({
    description: 'PAGO_NO_APROBADO: solo los pagos aprobados tienen recibo.',
  })
  obtener(
    @Param('id', ParseIdPipe) id: string,
    @Param('pagoId', ParseIdPipe) pagoId: string,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.recibos.reciboDelInquilino(inquilinoId, id, pagoId);
  }

  @Get('contratos/:id/pagos/:pagoId/recibo/anulado/pdf')
  @ApiReciboAnulado('inquilino')
  anulado(
    @Param('id', ParseIdPipe) id: string,
    @Param('pagoId', ParseIdPipe) pagoId: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<StreamableFile> {
    return this.recibos.anuladoDelInquilino(inquilinoId, id, pagoId);
  }
}
