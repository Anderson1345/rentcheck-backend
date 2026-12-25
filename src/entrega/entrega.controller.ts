import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Patch,
  Post,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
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
  ApiParam,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Momento } from '@prisma/client';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import {
  type ArchivosPorCampo,
  interceptorArchivosValidados,
} from '../common/interceptor-archivos';
import {
  TAMANO_MAXIMO_FOTO_INVENTARIO,
  TIPOS_ARCHIVO_FOTO_INVENTARIO,
} from '../common/limites-archivo.constants';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { deArrendador, deInquilino } from '../common/quien-mira';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { ApiCuerpoConArchivos } from '../servicio/api-factura';
import {
  AceptarActaDto,
  ActaEntregaDto,
  ActasEntregaDto,
  AgregarFotoEntregaDto,
  CompararEntregaDto,
  GuardarActaDto,
} from './dto/entrega.dto';
import { EntregaService, MAXIMO_FOTOS_INQUILINO } from './entrega.service';

const NO_ES_SUYO = 'El contrato o el acta no existe o no es suyo.';

const Listar = () =>
  applyDecorators(
    Get(),
    ApiOperation({
      summary: 'Las actas de entrega y de devolución, con todas sus versiones',
      description:
        'Quien vive ahí no ve la que todavía no le han enviado. Sin actas, la lista va vacía: las fotos de inventario siguen igual que siempre.',
    }),
    ApiOkResponse({ type: ActasEntregaDto }),
    ApiNotFoundResponse({ description: NO_ES_SUYO }),
  );
const Comparar = () =>
  applyDecorators(
    Get('comparar'),
    ApiOperation({
      summary: 'Las fotos de la entrega y de la devolución, por zona',
      description: 'Con sus notas y fechas. No concluye nada.',
    }),
    ApiOkResponse({ type: CompararEntregaDto }),
    ApiNotFoundResponse({ description: NO_ES_SUYO }),
  );
const LeerActa = () =>
  applyDecorators(
    Get('actas/:actaId'),
    ApiOperation({ summary: 'Un acta con sus fotos y sus notas' }),
    ApiOkResponse({ type: ActaEntregaDto }),
    ApiNotFoundResponse({ description: NO_ES_SUYO }),
  );
const Pdf = () =>
  applyDecorators(
    Get('actas/:actaId/pdf'),
    ApiOperation({
      summary: 'El acta en PDF',
      description:
        'Con las fotos, las notas, las llaves, las lecturas y cómo se respondió. Se hace al pedirlo y no se guarda.',
    }),
    ApiProduces('application/pdf'),
    ApiOkResponse({ schema: { type: 'string', format: 'binary' } }),
    ApiNotFoundResponse({ description: NO_ES_SUYO }),
    ApiConflictResponse({ description: 'ENTREGA_SIN_ENVIAR.' }),
  );
const ApiMomento = () =>
  ApiParam({ name: 'momento', enum: Momento, enumName: 'Momento' });

@ApiTags('Contratos')
@Controller('contratos/:id/entrega')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class EntregaArrendadorController {
  constructor(private readonly entregas: EntregaService) {}

  @Listar()
  listar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ActasEntregaDto> {
    return this.entregas.listar(id, deArrendador(arrendadorId));
  }

  @Comparar()
  comparar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<CompararEntregaDto> {
    return this.entregas.comparar(id, deArrendador(arrendadorId));
  }

  @LeerActa()
  leer(
    @Param('id', ParseIdPipe) id: string,
    @Param('actaId', ParseIdPipe) actaId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ActaEntregaDto> {
    return this.entregas.leer(id, actaId, deArrendador(arrendadorId));
  }

  @Pdf()
  pdf(
    @Param('id', ParseIdPipe) id: string,
    @Param('actaId', ParseIdPipe) actaId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<StreamableFile> {
    return enviarPdf(this.entregas, id, actaId, deArrendador(arrendadorId));
  }

  @Patch(':momento')
  @ApiMomento()
  @ApiOperation({
    summary: 'Guardar las llaves, las lecturas y la observación',
    description:
      'Las fotos se siguen subiendo a `fotos-inventario`. Si la última ya se envió, empieza una versión nueva con los mismos datos; la enviada no cambia.',
  })
  @ApiOkResponse({ type: ActaEntregaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: NO_ES_SUYO })
  @ApiConflictResponse({ description: 'CONTRATO_NO_ACTIVO.' })
  guardar(
    @Param('id', ParseIdPipe) id: string,
    @Param('momento', new ParseEnumPipe(Momento)) momento: Momento,
    @ArrendadorActual() arrendadorId: string,
    @Body() dto: GuardarActaDto,
  ): Promise<ActaEntregaDto> {
    return this.entregas.guardar(id, arrendadorId, momento, dto);
  }

  @Post(':momento/enviar')
  @HttpCode(HttpStatus.OK)
  @ApiMomento()
  @ApiOperation({
    summary: 'Enviar la entrega con las fotos que haya',
    description:
      'Desde ahí esa versión no cambia ni se borra. Para agregar una foto o corregir algo se envía otra, y la anterior se conserva. No responder no cuenta como aceptar.',
  })
  @ApiOkResponse({ type: ActaEntregaDto })
  @ApiNotFoundResponse({ description: NO_ES_SUYO })
  @ApiConflictResponse({
    description: 'ENTREGA_VACIA, ENTREGA_SIN_CAMBIOS o CONTRATO_NO_ACTIVO.',
  })
  enviar(
    @Param('id', ParseIdPipe) id: string,
    @Param('momento', new ParseEnumPipe(Momento)) momento: Momento,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ActaEntregaDto> {
    return this.entregas.enviar(id, arrendadorId, momento);
  }
}

@ApiTags('Contratos')
@Controller('inquilino/contratos/:id/entrega')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class EntregaInquilinoController {
  constructor(private readonly entregas: EntregaService) {}

  @Listar()
  listar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<ActasEntregaDto> {
    return this.entregas.listar(id, deInquilino(inquilinoId));
  }

  @Comparar()
  comparar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<CompararEntregaDto> {
    return this.entregas.comparar(id, deInquilino(inquilinoId));
  }

  @LeerActa()
  leer(
    @Param('id', ParseIdPipe) id: string,
    @Param('actaId', ParseIdPipe) actaId: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<ActaEntregaDto> {
    return this.entregas.leer(id, actaId, deInquilino(inquilinoId));
  }

  @Pdf()
  pdf(
    @Param('id', ParseIdPipe) id: string,
    @Param('actaId', ParseIdPipe) actaId: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<StreamableFile> {
    return enviarPdf(this.entregas, id, actaId, deInquilino(inquilinoId));
  }

  @Post('actas/:actaId/fotos')
  @UseInterceptors(
    interceptorArchivosValidados(
      ['foto'],
      TIPOS_ARCHIVO_FOTO_INVENTARIO,
      TAMANO_MAXIMO_FOTO_INVENTARIO,
    ),
  )
  @ApiOperation({
    summary: 'Agregar una foto propia antes de responder',
    description: `Queda marcada como de quien vive ahí. Hasta ${MAXIMO_FOTOS_INQUILINO} por acta.`,
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y misma foto no la repite y responde con `Idempotent-Replayed: true`.',
  })
  @ApiCuerpoConArchivos(AgregarFotoEntregaDto, {
    foto: 'Obligatoria: JPEG o PNG de hasta 10 MB.',
  })
  @ApiCreatedResponse({ type: ActaEntregaDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION, FALTA_LA_FOTO o IDEMPOTENCY_KEY_INVALIDA.',
  })
  @ApiNotFoundResponse({ description: NO_ES_SUYO })
  @ApiConflictResponse({
    description:
      'ENTREGA_CAMBIO, ENTREGA_YA_RESPONDIDA, DEMASIADAS_FOTOS o SOLICITUD_EN_PROCESO.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
  })
  async agregarFoto(
    @Param('id', ParseIdPipe) id: string,
    @Param('actaId', ParseIdPipe) actaId: string,
    @InquilinoActual() inquilinoId: string,
    @Body() dto: AgregarFotoEntregaDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<ActaEntregaDto> {
    const { acta, repetido } = await this.entregas.agregarFoto(
      id,
      actaId,
      inquilinoId,
      dto,
      archivos?.foto?.[0],
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return acta;
  }

  @Post('actas/:actaId/aceptar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Aceptar la entrega, con notas o sin ellas',
    description:
      'Solo desde la cuenta de quien vive ahí y solo la última que se envió. Lo que no lleve nota queda «Sin comentarios», no como que está bien.',
  })
  @ApiOkResponse({ type: ActaEntregaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o FOTO_DE_OTRA_ENTREGA.' })
  @ApiNotFoundResponse({ description: NO_ES_SUYO })
  @ApiConflictResponse({
    description:
      'ENTREGA_CAMBIO (hay una versión más nueva) o ENTREGA_YA_RESPONDIDA.',
  })
  aceptar(
    @Param('id', ParseIdPipe) id: string,
    @Param('actaId', ParseIdPipe) actaId: string,
    @InquilinoActual() inquilinoId: string,
    @Body() { notas }: AceptarActaDto,
  ): Promise<ActaEntregaDto> {
    return this.entregas.aceptar(id, actaId, inquilinoId, notas ?? []);
  }
}

async function enviarPdf(
  entregas: EntregaService,
  ...datos: Parameters<EntregaService['pdf']>
): Promise<StreamableFile> {
  const { nombre, pdf } = await entregas.pdf(...datos);
  return new StreamableFile(pdf, {
    type: 'application/pdf',
    disposition: `attachment; filename="${nombre}"`,
  });
}
