import {
  BadRequestException,
  Body,
  Controller,
  HttpStatus,
  Param,
  Patch,
  Post,
  Res,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { interceptorArchivo } from '../common/interceptor-archivo';
import {
  TAMANO_MAXIMO_DOCUMENTO,
  TIPOS_ARCHIVO_DOCUMENTO,
} from '../common/limites-archivo.constants';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { interceptorContenidoArchivo } from '../common/validar-contenido-archivo';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { DocumentoDeContratoDto } from '../inquilino-panel/dto/contrato-inquilino-respuesta.dto';
import { ArriendoExistenteService } from './arriendo-existente.service';
import {
  DocumentoContratoService,
  MAXIMO_PAGINAS_APORTADAS,
} from './documento-contrato.service';
import {
  ArriendoExistenteRespuestaDto,
  CorregirSaldoAnteriorDto,
  RegistrarExistenteDto,
} from './dto/arriendo-existente.dto';

/** Arriendos que ya existían antes de usar RentCheck (BK1 F3). */
@ApiTags('Contratos')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ArriendoExistenteController {
  constructor(
    private readonly arriendos: ArriendoExistenteService,
    private readonly documentos: DocumentoContratoService,
  ) {}

  @Post('existente')
  @ApiOperation({
    summary: 'Registrar un arriendo que ya existe',
    description:
      'No pide la cédula del arrendador ni hace contrato, otrosí o PDF. La cuenta empieza en `cuentas_desde`: los meses anteriores no se generan, y lo que se debía va en `saldo_anterior_centavos`. El contrato queda ACTIVO y con código de acceso. Si supera el tope legal solo se advierte (`supera_tope`).',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). La misma clave con el mismo contenido devuelve el mismo contrato con `Idempotent-Replayed: true`.',
  })
  @ApiCreatedResponse({ type: ArriendoExistenteRespuestaDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION, LUGAR_REQUERIDO, LUGAR_AMBIGUO, INQUILINO_REQUERIDO, INQUILINO_AMBIGUO, INQUILINO_DATOS_INVALIDOS, FECHA_INICIO_FUTURA, CUENTAS_DESDE_INVALIDA, FECHA_FIN_PASADA, FECHA_FIN_REQUERIDA (local o parqueadero), ULTIMO_AUMENTO_INVALIDO, DEPOSITO_NO_PERMITIDO_VIVIENDA o IDEMPOTENCY_KEY_INVALIDA.',
  })
  @ApiNotFoundResponse({
    description: 'La unidad o el inquilino no son del arrendador.',
  })
  @ApiConflictResponse({
    description:
      'La unidad ya tiene un contrato activo, TRASLAPE_DE_CONTRATOS o SOLICITUD_EN_PROCESO.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'IDEMPOTENCY_KEY_REUTILIZADA: la clave ya se usó con un contenido distinto.',
  })
  async registrar(
    @Body() dto: RegistrarExistenteDto,
    @ArrendadorActual() arrendadorId: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    const { contrato, reproducido } = await this.arriendos.registrar(
      dto,
      arrendadorId,
      clave,
    );
    if (reproducido) {
      respuesta.setHeader('Idempotent-Replayed', 'true');
    }
    return contrato;
  }

  @Patch(':id/saldo-anterior')
  @ApiOperation({
    summary: 'Corregir el saldo de antes y desde cuándo van las cuentas',
    description:
      'Solo en un arriendo que ya existía, en cualquier estado, mientras el inquilino no haya entrado a su cuenta y el contrato no tenga ningún pago. Con las reglas de `POST /contratos/existente`: se envía uno de los dos campos o los dos, y un saldo de 0 es que no se debía nada. Recalcula la cuenta. Después de vincularse, un saldo equivocado se arregla con un desacuerdo.',
  })
  @ApiOkResponse({ type: ArriendoExistenteRespuestaDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, SIN_CAMPOS o CUENTAS_DESDE_INVALIDA.',
  })
  @ApiNotFoundResponse({
    description: 'El contrato no existe o no es del arrendador.',
  })
  @ApiConflictResponse({ description: 'SALDO_NO_EDITABLE.' })
  corregirSaldo(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: CorregirSaldoAnteriorDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.arriendos.corregirSaldo(id, arrendadorId, dto);
  }

  @Post(':id/contrato-aportado')
  @UseInterceptors(
    interceptorArchivo('archivo', {
      storage: memoryStorage(),
      fileFilter: (_req, file, callback) =>
        TIPOS_ARCHIVO_DOCUMENTO.includes(file.mimetype)
          ? callback(null, true)
          : callback(
              new UnsupportedMediaTypeException(
                'Tipo de archivo no permitido. Solo se aceptan JPEG, PNG o PDF.',
              ),
              false,
            ),
      limits: { fileSize: TAMANO_MAXIMO_DOCUMENTO },
    }),
    interceptorContenidoArchivo(TIPOS_ARCHIVO_DOCUMENTO),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['archivo'],
      properties: {
        archivo: {
          type: 'string',
          format: 'binary',
          description: 'Una página en JPEG o PNG, o un PDF, de hasta 10 MB.',
        },
      },
    },
  })
  @ApiOperation({
    summary: 'Subir una página del contrato escrito de un arriendo existente',
    description: `Una petición por página o PDF (hasta ${MAXIMO_PAGINAS_APORTADAS}). Cada una queda como un documento CONTRATO_APORTADO con su huella y nunca se sobrescribe; la app lo muestra como «Lo subió el arrendador». Subir otra vez el mismo archivo responde 200 con el que ya estaba.`,
  })
  @ApiCreatedResponse({ type: DocumentoDeContratoDto })
  @ApiOkResponse({
    type: DocumentoDeContratoDto,
    description: 'Ese archivo ya estaba guardado.',
  })
  @ApiBadRequestResponse({ description: 'ARCHIVO_REQUERIDO.' })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'CONTRATO_NO_ADMITE_APORTADO (el contrato lo hizo RentCheck) o DEMASIADAS_PAGINAS.',
  })
  @ApiPayloadTooLargeResponse({ description: 'CARGA_DEMASIADO_GRANDE.' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'No es JPEG, PNG ni PDF (o ARCHIVO_CONTENIDO_INVALIDO).',
  })
  async aportar(
    @Param('id', ParseIdPipe) id: string,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @ArrendadorActual() arrendadorId: string,
    @Res({ passthrough: true }) respuesta: Response,
  ) {
    if (!archivo) {
      throw new BadRequestException({
        codigo: 'ARCHIVO_REQUERIDO',
        mensaje: 'Adjunta la foto o el PDF del contrato.',
      });
    }
    const { documento, creado } = await this.documentos.aportar(
      id,
      arrendadorId,
      archivo,
    );
    respuesta.status(creado ? HttpStatus.CREATED : HttpStatus.OK);
    return documento;
  }
}
