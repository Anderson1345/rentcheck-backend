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
  Res,
  type StreamableFile,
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
  ApiProduces,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { PermiteAyudante } from '../ayudante/permite-ayudante';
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
  TAMANO_MAXIMO_COMPROBANTE,
  TIPOS_ARCHIVO_COMPROBANTE,
} from '../common/limites-archivo.constants';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { deArrendador, deInquilino } from '../common/quien-mira';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { ApiCuerpoConArchivos } from '../servicio/api-factura';
import { AvisoCobroService } from './aviso-cobro.service';
import {
  AnotarAvisoCobroDto,
  AvisosCobroDto,
  ExpedienteQueryDto,
  GuardarSoporteDto,
  RetirarSoporteDto,
  SoporteDto,
  SoportesDto,
  VistaPreviaExpedienteDto,
} from './dto/expediente.dto';
import { EXPEDIENTES_POR_HORA, ExpedienteService } from './expediente.service';
import { MAXIMO_SOPORTES, SoporteService } from './soporte.service';

const NO_ES_SUYO = 'El contrato no existe o no es suyo.';

// ---- Avisos de cobro ----

@ApiTags('Contratos')
@Controller('contratos/:id/avisos-cobro')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: NO_ES_SUYO })
export class AvisoCobroController {
  constructor(private readonly avisos: AvisoCobroService) {}

  @PermiteAyudante('PAGOS')
  @Get()
  @ApiOperation({
    summary: 'Cuándo se abrió por última vez el mensaje o la llamada de cobro',
    description:
      'Para avisar, antes de abrir otro, que hoy ya se escribió o se llamó.',
  })
  @ApiOkResponse({ type: AvisosCobroDto })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<AvisosCobroDto> {
    return this.avisos.ultimos(id, arrendadorId);
  }

  @PermiteAyudante('PAGOS')
  @Post()
  @ApiOperation({
    summary: 'Anotar que se abrió el mensaje o la llamada de cobro',
    description:
      'No dice que se envió ni que contestaron: RentCheck no lo sabe. No recibe el texto ni el teléfono. Repetirlo en el mismo minuto no agrega otro. Los dos lo ven en la historia.',
  })
  @ApiCreatedResponse({ type: AvisosCobroDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  anotar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() dto: AnotarAvisoCobroDto,
  ): Promise<AvisosCobroDto> {
    return this.avisos.anotar(id, arrendadorId, dto);
  }
}

// ---- Soportes ----

const ListarSoportes = () =>
  applyDecorators(
    Get(),
    ApiOperation({
      summary: 'Los soportes guardados con el arriendo',
      description:
        'Los de las dos partes, también los retirados. El archivo de uno retirado solo lo abre quien lo subió.',
    }),
    ApiOkResponse({ type: SoportesDto }),
  );
const GuardarSoporte = () =>
  applyDecorators(
    Post(),
    UseInterceptors(
      interceptorArchivosValidados(
        ['archivo'],
        TIPOS_ARCHIVO_COMPROBANTE,
        TAMANO_MAXIMO_COMPROBANTE,
      ),
    ),
    ApiOperation({
      summary: 'Guardar un soporte: una respuesta, una carta u otro papel',
      description: `La otra parte también lo ve. Hasta ${MAXIMO_SOPORTES} sin retirar por arriendo. No se borra ni se cambia: se retira con motivo.`,
    }),
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido no lo repite y responde con `Idempotent-Replayed: true`.',
    }),
    ApiCuerpoConArchivos(GuardarSoporteDto, {
      archivo: 'Obligatorio: JPEG, PNG o PDF de hasta 10 MB.',
    }),
    ApiCreatedResponse({ type: SoporteDto }),
    ApiBadRequestResponse({
      description: 'VALIDACION, FALTA_EL_ARCHIVO o IDEMPOTENCY_KEY_INVALIDA.',
    }),
    ApiConflictResponse({
      description: 'DEMASIADOS_SOPORTES o SOLICITUD_EN_PROCESO.',
    }),
    ApiUnprocessableEntityResponse({
      description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
    }),
  );
const RetirarSoporte = () =>
  applyDecorators(
    Post(':soporteId/retirar'),
    HttpCode(HttpStatus.OK),
    ApiOperation({
      summary: 'Retirar un soporte propio, con motivo',
      description:
        'No se borra: los dos siguen viendo qué era, quién lo subió y por qué se retiró.',
    }),
    ApiOkResponse({ type: SoporteDto }),
    ApiBadRequestResponse({ description: 'VALIDACION.' }),
    ApiConflictResponse({
      description: 'NO_ES_TU_SOPORTE o SOPORTE_YA_RETIRADO.',
    }),
  );

async function guardarSoporte(
  soportes: SoporteService,
  respuesta: Response,
  ...datos: Parameters<SoporteService['guardar']>
): Promise<SoporteDto> {
  const { soporte, repetido } = await soportes.guardar(...datos);
  if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
  return soporte;
}

@ApiTags('Contratos')
@Controller('contratos/:id/soportes')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: NO_ES_SUYO })
export class SoporteArrendadorController {
  constructor(private readonly soportes: SoporteService) {}

  @ListarSoportes()
  listar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<SoportesDto> {
    return this.soportes.listar(id, deArrendador(yo));
  }

  @GuardarSoporte()
  guardar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Body() dto: GuardarSoporteDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<SoporteDto> {
    return guardarSoporte(
      this.soportes,
      respuesta,
      id,
      deArrendador(yo),
      dto,
      archivos?.archivo?.[0],
      clave,
    );
  }

  @RetirarSoporte()
  retirar(
    @Param('id', ParseIdPipe) id: string,
    @Param('soporteId', ParseIdPipe) soporteId: string,
    @ArrendadorActual() yo: string,
    @Body() { motivo }: RetirarSoporteDto,
  ): Promise<SoporteDto> {
    return this.soportes.retirar(id, soporteId, deArrendador(yo), motivo);
  }
}

@ApiTags('Contratos')
@Controller('inquilino/contratos/:id/soportes')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: NO_ES_SUYO })
export class SoporteInquilinoController {
  constructor(private readonly soportes: SoporteService) {}

  @ListarSoportes()
  listar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<SoportesDto> {
    return this.soportes.listar(id, deInquilino(yo));
  }

  @GuardarSoporte()
  guardar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() dto: GuardarSoporteDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<SoporteDto> {
    return guardarSoporte(
      this.soportes,
      respuesta,
      id,
      deInquilino(yo),
      dto,
      archivos?.archivo?.[0],
      clave,
    );
  }

  @RetirarSoporte()
  retirar(
    @Param('id', ParseIdPipe) id: string,
    @Param('soporteId', ParseIdPipe) soporteId: string,
    @InquilinoActual() yo: string,
    @Body() { motivo }: RetirarSoporteDto,
  ): Promise<SoporteDto> {
    return this.soportes.retirar(id, soporteId, deInquilino(yo), motivo);
  }
}

// ---- Expediente ----

const VistaPrevia = () =>
  applyDecorators(
    Get('vista-previa'),
    ApiOperation({
      summary: 'Qué traería el expediente, antes de pedirlo',
      description:
        'Cuántos registros, fotos y archivos hay en cada sección y cuántas páginas saldrían, más o menos. No cuenta para el límite por hora.',
    }),
    ApiOkResponse({ type: VistaPreviaExpedienteDto }),
    ApiBadRequestResponse({ description: 'VALIDACION: secciones o meses.' }),
  );
const Descargar = (ruta: 'pdf' | 'zip', summary: string, description: string) =>
  applyDecorators(
    Get(ruta),
    ApiOperation({
      summary,
      description: `${description} Trae solo lo que quien lo pide ya puede ver en la app. Hasta ${EXPEDIENTES_POR_HORA} por hora por persona, entre PDF y ZIP.`,
    }),
    ApiProduces(`application/${ruta}`),
    ApiOkResponse({ schema: { type: 'string', format: 'binary' } }),
    ApiBadRequestResponse({ description: 'VALIDACION: secciones o meses.' }),
    ApiTooManyRequestsResponse({ description: 'DEMASIADOS_EXPEDIENTES.' }),
  );
const Pdf = () =>
  Descargar(
    'pdf',
    'El expediente en PDF',
    'Un resumen con índice, por secciones y por fecha, con el número y la huella de cada documento. Dice que no reemplaza los originales. No se guarda.',
  );
const Zip = () =>
  Descargar(
    'zip',
    'El expediente en ZIP, con los archivos originales',
    'El PDF, los originales y un INDICE.csv con la huella SHA-256 de cada uno. Un archivo que no esté disponible sale en el índice y dice que falta.',
  );

@ApiTags('Expediente')
@Controller('contratos/:id/expediente')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: NO_ES_SUYO })
export class ExpedienteArrendadorController {
  constructor(private readonly expedientes: ExpedienteService) {}

  @VistaPrevia()
  vistaPrevia(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Query() query: ExpedienteQueryDto,
  ): Promise<VistaPreviaExpedienteDto> {
    return this.expedientes.vistaPrevia(id, deArrendador(yo), query);
  }

  @Pdf()
  pdf(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Query() query: ExpedienteQueryDto,
  ): Promise<StreamableFile> {
    return this.expedientes.pdf(id, deArrendador(yo), query);
  }

  @Zip()
  zip(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Query() query: ExpedienteQueryDto,
  ): Promise<StreamableFile> {
    return this.expedientes.zip(id, deArrendador(yo), query);
  }
}

@ApiTags('Expediente')
@Controller('inquilino/contratos/:id/expediente')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: NO_ES_SUYO })
export class ExpedienteInquilinoController {
  constructor(private readonly expedientes: ExpedienteService) {}

  @VistaPrevia()
  vistaPrevia(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Query() query: ExpedienteQueryDto,
  ): Promise<VistaPreviaExpedienteDto> {
    return this.expedientes.vistaPrevia(id, deInquilino(yo), query);
  }

  @Pdf()
  pdf(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Query() query: ExpedienteQueryDto,
  ): Promise<StreamableFile> {
    return this.expedientes.pdf(id, deInquilino(yo), query);
  }

  @Zip()
  zip(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Query() query: ExpedienteQueryDto,
  ): Promise<StreamableFile> {
    return this.expedientes.zip(id, deInquilino(yo), query);
  }
}
