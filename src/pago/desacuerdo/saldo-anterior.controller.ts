import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UploadedFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { RolSolicitante } from '@prisma/client';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe';
import { TextoDesacuerdoDto } from './dto';
import { conFotoOpcional, CUERPO_VERSION } from './pago-desacuerdo.controller';
import {
  CorregirSaldoDto,
  SaldoAnteriorDetalleDto,
} from './saldo-anterior.dto';
import { SaldoAnteriorService } from './saldo-anterior.service';

const NO_ES_DEL_ARRENDADOR =
  'El contrato no existe, no pertenece al arrendador o no tiene saldo de antes.';
const NO_ES_DEL_INQUILINO =
  'El contrato no existe, es de otra persona, no está vinculado, está cancelado o no tiene saldo de antes.';

@ApiTags('Contratos')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class SaldoAnteriorController {
  constructor(private readonly saldos: SaldoAnteriorService) {}

  @Get(':id/saldo-anterior')
  @ApiOperation({
    summary: 'El saldo de antes y su desacuerdo (arrendador)',
  })
  @ApiOkResponse({ type: SaldoAnteriorDetalleDto })
  @ApiNotFoundResponse({ description: NO_ES_DEL_ARRENDADOR })
  leer(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.saldos.leer(id, {
      rol: RolSolicitante.ARRENDADOR,
      id: arrendadorId,
    });
  }

  @Post(':id/saldo-anterior/desacuerdo/versiones')
  @conFotoOpcional()
  @ApiConsumes('multipart/form-data')
  @ApiBody(CUERPO_VERSION)
  @ApiOperation({
    summary:
      'Contar algo más en el desacuerdo sobre el saldo de antes (arrendador)',
  })
  @ApiCreatedResponse({ type: SaldoAnteriorDetalleDto })
  @ApiBadRequestResponse({
    description: 'VERSION_VACIA (ni texto ni foto) o VALIDACION.',
  })
  @ApiNotFoundResponse({ description: NO_ES_DEL_ARRENDADOR })
  @ApiConflictResponse({ description: 'SIN_DESACUERDO_ABIERTO.' })
  @ApiPayloadTooLargeResponse({ description: 'CARGA_DEMASIADO_GRANDE.' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'No es una foto JPEG o PNG (o ARCHIVO_CONTENIDO_INVALIDO).',
  })
  agregarVersion(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: TextoDesacuerdoDto,
    @UploadedFile() foto: Express.Multer.File | undefined,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.saldos.agregarVersion(
      id,
      { rol: RolSolicitante.ARRENDADOR, id: arrendadorId },
      dto.texto,
      foto,
    );
  }

  @Post(':id/saldo-anterior/desacuerdo/resolver')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cerrar el desacuerdo corrigiendo el saldo de antes (arrendador)',
  })
  @ApiOkResponse({ type: SaldoAnteriorDetalleDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_ES_DEL_ARRENDADOR })
  @ApiConflictResponse({
    description:
      'SIN_DESACUERDO_ABIERTO o SALDO_MENOR_QUE_LO_ABONADO (`detalles.pagado_centavos`).',
  })
  resolver(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: CorregirSaldoDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.saldos.corregir(id, arrendadorId, dto.saldo_anterior_centavos);
  }
}

@ApiTags('Contratos')
@Controller('inquilino/contratos')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class SaldoAnteriorInquilinoController {
  constructor(private readonly saldos: SaldoAnteriorService) {}

  @Get(':id/saldo-anterior')
  @ApiOperation({
    summary: 'El saldo de antes y su desacuerdo (inquilino)',
  })
  @ApiOkResponse({ type: SaldoAnteriorDetalleDto })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  leer(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.saldos.leer(id, {
      rol: RolSolicitante.INQUILINO,
      id: inquilinoId,
    });
  }

  @Post(':id/saldo-anterior/desacuerdo')
  @ApiOperation({
    summary: 'No estar de acuerdo con el saldo de antes (inquilino)',
    description: 'Abre un desacuerdo del contrato. El saldo no cambia.',
  })
  @ApiCreatedResponse({ type: SaldoAnteriorDetalleDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  @ApiConflictResponse({ description: 'DESACUERDO_YA_ABIERTO.' })
  abrir(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: TextoDesacuerdoDto,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.saldos.abrir(id, inquilinoId, dto.texto);
  }

  @Post(':id/saldo-anterior/desacuerdo/versiones')
  @conFotoOpcional()
  @ApiConsumes('multipart/form-data')
  @ApiBody(CUERPO_VERSION)
  @ApiOperation({
    summary:
      'Contar algo más en el desacuerdo sobre el saldo de antes (inquilino)',
  })
  @ApiCreatedResponse({ type: SaldoAnteriorDetalleDto })
  @ApiBadRequestResponse({
    description: 'VERSION_VACIA (ni texto ni foto) o VALIDACION.',
  })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  @ApiConflictResponse({ description: 'SIN_DESACUERDO_ABIERTO.' })
  @ApiPayloadTooLargeResponse({ description: 'CARGA_DEMASIADO_GRANDE.' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'No es una foto JPEG o PNG (o ARCHIVO_CONTENIDO_INVALIDO).',
  })
  agregarVersion(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: TextoDesacuerdoDto,
    @UploadedFile() foto: Express.Multer.File | undefined,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.saldos.agregarVersion(
      id,
      { rol: RolSolicitante.INQUILINO, id: inquilinoId },
      dto.texto,
      foto,
    );
  }

  @Post(':id/saldo-anterior/desacuerdo/resolver')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cerrar el desacuerdo aceptando el saldo de antes (inquilino)',
  })
  @ApiOkResponse({ type: SaldoAnteriorDetalleDto })
  @ApiNotFoundResponse({ description: NO_ES_DEL_INQUILINO })
  @ApiConflictResponse({
    description: 'SIN_DESACUERDO_ABIERTO.',
  })
  resolver(
    @Param('id', ParseIdPipe) id: string,

    @InquilinoActual() inquilinoId: string,
  ) {
    return this.saldos.aceptar(id, inquilinoId);
  }
}
