import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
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
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import {
  type ArchivosPorCampo,
  interceptorArchivosValidados,
} from '../../common/interceptor-archivos';
import {
  TAMANO_MAXIMO_FOTO_INVENTARIO,
  TIPOS_ARCHIVO_FOTO_INVENTARIO,
} from '../../common/limites-archivo.constants';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe';
import { mesDeTexto } from '../al-dia.util';
import { ApiCuerpoConArchivos } from '../api-factura';
import { MesQueryDto } from '../dto/servicio.dto';
import {
  AjusteRepartoDto,
  ConfirmarRepartoDto,
  CrearReglaDto,
  MarcarParteDto,
  MiParteDto,
  RechazarReclamoDto,
  ReclamarParteDto,
  ReglaDelInquilinoDto,
  ReglaRepartoDto,
  RepartoDto,
  VistaPreviaRepartoDto,
} from './dto/reparto.dto';
import { ReglaRepartoService } from './regla-reparto.service';
import { RepartoService } from './reparto.service';

const ERRORES_DE_REPARTO =
  'SIN_REGLA, SIN_PARTICIPANTES, FACTURA_ANULADA o, al confirmar, REPARTO_CAMBIO (hay que ver la vista previa otra vez)';
const ERRORES_DE_PESOS =
  'VALIDACION, SIN_UNIDADES, PORCENTAJES_NO_SUMAN_100, PERSONAS_INVALIDAS';

/** Repartir un recibo compartido, para quien arrienda (BK1 F10). */
@ApiTags('Reparto de servicios')
@Controller()
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({ description: 'No existe o es de otra persona.' })
export class RepartoController {
  constructor(
    private readonly reglas: ReglaRepartoService,
    private readonly repartos: RepartoService,
  ) {}

  @Get('inmuebles/:inmuebleId/reglas-reparto')
  @ApiOperation({
    summary: 'Cómo se reparte cada servicio: lo de hoy y lo que viene',
  })
  @ApiOkResponse({ type: [ReglaRepartoDto] })
  listarReglas(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ReglaRepartoDto[]> {
    return this.reglas.listar(inmuebleId, arrendadorId);
  }

  @Post('inmuebles/:inmuebleId/reglas-reparto')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Decir cómo se reparte un servicio',
    description:
      'Rige desde el mes que se diga hacia adelante y avisa a quienes participan. No cambia ningún reparto ya enviado. Repetir la misma regla no hace nada.',
  })
  @ApiOkResponse({ type: [ReglaRepartoDto] })
  @ApiBadRequestResponse({
    description: `${ERRORES_DE_PESOS}, MES_PASADO o ADMINISTRACION_NO_SE_REPARTE.`,
  })
  @ApiConflictResponse({
    description:
      'SERVICIO_NO_CORRESPONDE: alguna unidad no tiene ese servicio para repartir.',
  })
  crearRegla(
    @Param('inmuebleId', ParseIdPipe) inmuebleId: string,
    @Body() dto: CrearReglaDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<ReglaRepartoDto[]> {
    return this.reglas.crear(inmuebleId, arrendadorId, dto);
  }

  @Post('facturas-servicio/:facturaId/reparto/vista-previa')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ver cuánto le toca a cada quien, sin mandar nada',
    description:
      'Con la regla del mes de la factura, o con un ajuste solo para esta. La suma siempre es el valor de la factura; la deuda anterior no se reparte.',
  })
  @ApiOkResponse({ type: VistaPreviaRepartoDto })
  @ApiBadRequestResponse({
    description: `${ERRORES_DE_PESOS} o AJUSTE_INCOMPLETO.`,
  })
  @ApiConflictResponse({ description: `${ERRORES_DE_REPARTO}.` })
  vistaPrevia(
    @Param('facturaId', ParseIdPipe) facturaId: string,
    @Body() dto: AjusteRepartoDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<VistaPreviaRepartoDto> {
    return this.repartos.vistaPrevia(facturaId, arrendadorId, dto);
  }

  @Post('facturas-servicio/:facturaId/reparto')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mandar el reparto que se vio en la vista previa',
    description:
      'Lleva la `huella` de la vista previa y el mismo ajuste, si hubo. Mandarlo dos veces no cobra dos veces. Un cambio crea una versión nueva; lo que alguien ya dio no cambia.',
  })
  @ApiOkResponse({ type: RepartoDto })
  @ApiBadRequestResponse({
    description: `${ERRORES_DE_PESOS} o AJUSTE_INCOMPLETO.`,
  })
  @ApiConflictResponse({ description: `${ERRORES_DE_REPARTO}.` })
  enviar(
    @Param('facturaId', ParseIdPipe) facturaId: string,
    @Body() dto: ConfirmarRepartoDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RepartoDto> {
    return this.repartos.enviar(facturaId, arrendadorId, dto);
  }

  @Get('facturas-servicio/:facturaId/reparto')
  @ApiOperation({ summary: 'El reparto enviado: partes, estados y reclamos' })
  @ApiOkResponse({ type: RepartoDto })
  ver(
    @Param('facturaId', ParseIdPipe) facturaId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RepartoDto> {
    return this.repartos.ver(facturaId, arrendadorId);
  }

  @Post('partes-factura/:parteId/recibida')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recibí esta parte' })
  @ApiOkResponse({ type: RepartoDto })
  @ApiConflictResponse({
    description:
      'PARTE_YA_RECIBIDA, PARTE_EN_RECLAMO, FACTURA_ANULADA o REPARTO_CAMBIO.',
  })
  recibida(
    @Param('parteId', ParseIdPipe) parteId: string,
    @Body() { medio }: MarcarParteDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RepartoDto> {
    return this.repartos.recibida(parteId, arrendadorId, medio);
  }

  @Post('partes-factura/:parteId/no-recibida')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Dicen que la dieron y no me ha llegado',
    description: 'La parte vuelve a quedar por dar.',
  })
  @ApiOkResponse({ type: RepartoDto })
  @ApiConflictResponse({
    description:
      'PARTE_SIN_CONFIRMAR, PARTE_EN_RECLAMO, FACTURA_ANULADA o REPARTO_CAMBIO.',
  })
  noRecibida(
    @Param('parteId', ParseIdPipe) parteId: string,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RepartoDto> {
    return this.repartos.noRecibida(parteId, arrendadorId);
  }

  @Post('reclamos-parte/:reclamoId/aceptar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Aceptar un reclamo con un reparto nuevo',
    description:
      'Primero se pide la vista previa con el ajuste. A los demás les llega que el reparto cambió, no quién reclamó.',
  })
  @ApiOkResponse({ type: RepartoDto })
  @ApiBadRequestResponse({
    description: `${ERRORES_DE_PESOS} o AJUSTE_INCOMPLETO.`,
  })
  @ApiConflictResponse({
    description: `RECLAMO_YA_RESUELTO, REPARTO_SIN_CAMBIOS, ${ERRORES_DE_REPARTO}.`,
  })
  aceptar(
    @Param('reclamoId', ParseIdPipe) reclamoId: string,
    @Body() dto: ConfirmarRepartoDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RepartoDto> {
    return this.repartos.aceptarReclamo(reclamoId, arrendadorId, dto);
  }

  @Post('reclamos-parte/:reclamoId/rechazar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Dejar la parte igual y explicar por qué' })
  @ApiOkResponse({ type: RepartoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o EXPLICACION_REQUERIDA.' })
  @ApiConflictResponse({
    description: 'RECLAMO_YA_RESUELTO o FACTURA_ANULADA.',
  })
  rechazar(
    @Param('reclamoId', ParseIdPipe) reclamoId: string,
    @Body() dto: RechazarReclamoDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<RepartoDto> {
    return this.repartos.rechazarReclamo(reclamoId, arrendadorId, dto);
  }
}

/** Mi parte de los recibos compartidos. De los demás, solo el peso (BK1 F10). */
@ApiTags('Reparto de servicios')
@Controller('inquilino/contratos/:id')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
@ApiNotFoundResponse({
  description: 'No existe, es de otra persona, no está vinculado o se canceló.',
})
export class RepartoInquilinoController {
  constructor(
    private readonly reglas: ReglaRepartoService,
    private readonly repartos: RepartoService,
  ) {}

  @Get('reglas-reparto')
  @ApiOperation({ summary: 'Cómo se reparten los servicios en los que estoy' })
  @ApiOkResponse({ type: [ReglaDelInquilinoDto] })
  reglasDeMiUnidad(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
  ): Promise<ReglaDelInquilinoDto[]> {
    return this.reglas.delInquilino(id, inquilinoId);
  }

  @Get('partes')
  @ApiOperation({
    summary: 'Mis partes, con la factura, la regla y la cuenta',
    description:
      'Sin `mes`, todas, de la más nueva a la más vieja. Una factura anulada sale con `anulada_en`.',
  })
  @ApiOkResponse({ type: [MiParteDto] })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  misPartes(
    @Param('id', ParseIdPipe) id: string,
    @Query() { mes }: MesQueryDto,
    @InquilinoActual() inquilinoId: string,
  ): Promise<MiParteDto[]> {
    return this.repartos.misPartes(
      id,
      inquilinoId,
      mes ? mesDeTexto(mes)! : undefined,
    );
  }

  @Post('partes/:parteId/dada')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ya di mi parte: queda por confirmar' })
  @ApiOkResponse({ type: MiParteDto })
  @ApiConflictResponse({
    description: 'PARTE_NO_ESTA_POR_DAR, FACTURA_ANULADA o REPARTO_CAMBIO.',
  })
  dada(
    @Param('id', ParseIdPipe) id: string,
    @Param('parteId', ParseIdPipe) parteId: string,
    @Body() { medio }: MarcarParteDto,
    @InquilinoActual() inquilinoId: string,
  ): Promise<MiParteDto> {
    return this.repartos.dada(id, parteId, inquilinoId, medio);
  }

  @Post('partes/:parteId/reclamo')
  @UseInterceptors(
    interceptorArchivosValidados(
      ['foto'],
      TIPOS_ARCHIVO_FOTO_INVENTARIO,
      TAMANO_MAXIMO_FOTO_INVENTARIO,
    ),
  )
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'No estoy de acuerdo con mi parte',
    description: 'La parte queda en espera hasta que respondan.',
  })
  @ApiCuerpoConArchivos(ReclamarParteDto, {
    foto: 'Opcional. JPEG o PNG, hasta 10 MB.',
  })
  @ApiOkResponse({ type: MiParteDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o MENSAJE_REQUERIDO.' })
  @ApiConflictResponse({
    description: 'PARTE_EN_RECLAMO, FACTURA_ANULADA o REPARTO_CAMBIO.',
  })
  reclamar(
    @Param('id', ParseIdPipe) id: string,
    @Param('parteId', ParseIdPipe) parteId: string,
    @Body() dto: ReclamarParteDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @InquilinoActual() inquilinoId: string,
  ): Promise<MiParteDto> {
    return this.repartos.reclamar(
      id,
      parteId,
      inquilinoId,
      dto,
      archivos?.foto?.[0],
    );
  }
}
