import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Res,
  type StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  applyDecorators,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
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
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { ApiCuerpoConArchivos } from '../servicio/api-factura';
import {
  InvitacionDetalleDto,
  InvitarDto,
  ResponderInvitacionDto,
} from './dto/invitacion.dto';
import {
  AnotarDanoPropioDto,
  AnotarPagoPropioDto,
  CrearMiArriendoDto,
  DanoPropioDto,
  EditarDanoPropioDto,
  EditarMiArriendoDto,
  FotoDePagoPropioDto,
  FotoPropiaDto,
  InvitacionArriendoDto,
  InvitacionCreadaDto,
  MiArriendoDto,
  MiArriendoResumenDto,
  PagoPropioDto,
  SubirFotoDeDanoDto,
  SubirFotoPropiaDto,
} from './dto/mi-arriendo.dto';
import { InvitacionService } from './invitacion.service';
import {
  MAXIMO_ACTIVOS,
  MAXIMO_FOTOS,
  MAXIMO_FOTOS_POR_DANO,
  MiArriendoService,
} from './mi-arriendo.service';

const CERRADO =
  'ARRIENDO_CERRADO: se terminó o ya es un contrato, y solo se puede ver';
const FOTO = 'JPEG o PNG de hasta 10 MB.';

/** Lo de toda ruta que crea algo desde la cola sin conexión. */
const ConClave = (conflictos: string) =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido no lo repite y responde con `Idempotent-Replayed: true`.',
    }),
    ApiConflictResponse({
      description: `${conflictos} o SOLICITUD_EN_PROCESO.`,
    }),
    ApiUnprocessableEntityResponse({
      description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
    }),
  );
const ConFoto = () =>
  UseInterceptors(
    interceptorArchivosValidados(
      ['foto'],
      TIPOS_ARCHIVO_FOTO_INVENTARIO,
      TAMANO_MAXIMO_FOTO_INVENTARIO,
    ),
  );

function conMarca<T>(
  respuesta: Response,
  { valor, repetido }: { valor: T; repetido: boolean },
): T {
  if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
  return valor;
}

/**
 * «Mi arriendo» (BK2 G7): las anotaciones de quien vive en arriendo aunque quien le arrienda no use la app. Nada de aquí
 * suma en un contrato.
 */
@ApiTags('Mi arriendo')
@Controller('inquilino/mi-arriendo')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class MiArriendoController {
  constructor(
    private readonly arriendos: MiArriendoService,
    private readonly invitaciones: InvitacionService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Los arriendos que lleva por su cuenta',
    description:
      'Primero los que sigue llevando. Los que ya son un contrato traen `contrato_id`.',
  })
  @ApiOkResponse({ type: MiArriendoResumenDto, isArray: true })
  listar(@InquilinoActual() yo: string): Promise<MiArriendoResumenDto[]> {
    return this.arriendos.listar(yo);
  }

  @Post()
  @ApiOperation({
    summary: 'Empezar a llevar un arriendo por su cuenta',
    description: `Son anotaciones de quien vive ahí: no crean un contrato ni avisan a nadie. Hasta ${MAXIMO_ACTIVOS} a la vez.`,
  })
  @ConClave('DEMASIADOS_ARRIENDOS')
  @ApiCreatedResponse({ type: MiArriendoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o MES_INVALIDO.' })
  async crear(
    @InquilinoActual() yo: string,
    @Body() dto: CrearMiArriendoDto,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<MiArriendoDto> {
    return conMarca(respuesta, await this.arriendos.crear(yo, dto, clave));
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Un arriendo con sus meses y pagos anotados',
    description:
      'Un mes sin nada dice SIN_ANOTAR. Nunca dice que se debe: aquí solo está lo que se escribió.',
  })
  @ApiOkResponse({ type: MiArriendoDto })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<MiArriendoDto> {
    return this.arriendos.ver(id, yo);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Corregir los datos del arriendo' })
  @ApiOkResponse({ type: MiArriendoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o MES_INVALIDO.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  @ApiConflictResponse({ description: `${CERRADO}, o HAY_PAGOS_ANTES.` })
  editar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() dto: EditarMiArriendoDto,
  ): Promise<MiArriendoDto> {
    return this.arriendos.editar(id, yo, dto);
  }

  @Post(':id/terminar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Dejar de llevarlo',
    description:
      'Queda de solo lectura y la invitación abierta deja de servir. No se deshace.',
  })
  @ApiOkResponse({ type: MiArriendoDto })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  @ApiConflictResponse({ description: `${CERRADO}.` })
  terminar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<MiArriendoDto> {
    return this.arriendos.terminar(id, yo);
  }

  @Get(':id/pdf')
  @ApiOperation({
    summary: 'Sus anotaciones en PDF',
    description:
      'La primera línea dice que las hizo quien vive ahí y que nadie más las ha confirmado. No es un recibo ni lleva número. No se guarda.',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  pdf(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<StreamableFile> {
    return this.arriendos.pdf(id, yo);
  }

  // ---- Pagos ----

  @Post(':id/pagos')
  @ConFoto()
  @ApiOperation({
    summary: 'Anotar un pago',
    description:
      'No emite recibo. No se corrige: se anula y se anota otro. La nota y la foto solo las ve quien las guarda.',
  })
  @ApiCuerpoConArchivos(AnotarPagoPropioDto, { foto: `Opcional: ${FOTO}` })
  @ConClave(`${CERRADO}, DEMASIADOS_PAGOS`)
  @ApiCreatedResponse({ type: PagoPropioDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION o MES_FUERA_DEL_ARRIENDO.',
  })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  async anotarPago(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() dto: AnotarPagoPropioDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<PagoPropioDto> {
    return conMarca(
      respuesta,
      await this.arriendos.anotarPago(id, yo, dto, archivos?.foto?.[0], clave),
    );
  }

  @Post(':id/pagos/:pagoId/anular')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Anular un pago anotado' })
  @ApiOkResponse({ type: PagoPropioDto })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  @ApiConflictResponse({ description: `${CERRADO}, o PAGO_YA_ANULADO.` })
  anularPago(
    @Param('id', ParseIdPipe) id: string,
    @Param('pagoId', ParseIdPipe) pagoId: string,
    @InquilinoActual() yo: string,
  ): Promise<PagoPropioDto> {
    return this.arriendos.anularPago(id, pagoId, yo);
  }

  @Get(':id/pagos/:pagoId/foto')
  @ApiOperation({ summary: 'La foto de un pago anotado' })
  @ApiOkResponse({ type: FotoDePagoPropioDto })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  fotoDePago(
    @Param('id', ParseIdPipe) id: string,
    @Param('pagoId', ParseIdPipe) pagoId: string,
    @InquilinoActual() yo: string,
  ): Promise<FotoDePagoPropioDto> {
    return this.arriendos.fotoDePago(id, pagoId, yo);
  }

  // ---- Daños ----

  @Get(':id/danos')
  @ApiOperation({ summary: 'Los daños anotados, del más nuevo al más viejo' })
  @ApiOkResponse({ type: DanoPropioDto, isArray: true })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  listarDanos(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<DanoPropioDto[]> {
    return this.arriendos.listarDanos(id, yo);
  }

  @Post(':id/danos')
  @ApiOperation({
    summary: 'Anotar un daño',
    description: `No le avisa a nadie. Sus fotos, hasta ${MAXIMO_FOTOS_POR_DANO}, van aparte.`,
  })
  @ConClave(`${CERRADO}, DEMASIADOS_DANOS`)
  @ApiCreatedResponse({ type: DanoPropioDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  async anotarDano(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() dto: AnotarDanoPropioDto,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<DanoPropioDto> {
    return conMarca(
      respuesta,
      await this.arriendos.anotarDano(id, yo, dto, clave),
    );
  }

  @Patch(':id/danos/:danoId')
  @ApiOperation({
    summary: 'Completar o corregir un daño',
    description:
      'Por ejemplo, cuándo quedó arreglado. Lo que no llega queda como estaba; null quita `avisado_el` o `arreglado_el`.',
  })
  @ApiOkResponse({ type: DanoPropioDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  @ApiConflictResponse({ description: `${CERRADO}.` })
  editarDano(
    @Param('id', ParseIdPipe) id: string,
    @Param('danoId', ParseIdPipe) danoId: string,
    @InquilinoActual() yo: string,
    @Body() dto: EditarDanoPropioDto,
  ): Promise<DanoPropioDto> {
    return this.arriendos.editarDano(id, danoId, yo, dto);
  }

  @Post(':id/danos/:danoId/fotos')
  @ConFoto()
  @ApiOperation({ summary: 'Agregar una foto a un daño' })
  @ApiCuerpoConArchivos(SubirFotoDeDanoDto, { foto: `Obligatoria: ${FOTO}` })
  @ConClave(`${CERRADO}, DEMASIADAS_FOTOS`)
  @ApiCreatedResponse({ type: FotoPropiaDto })
  @ApiBadRequestResponse({ description: 'FALTA_EL_ARCHIVO.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  async subirFotoDeDano(
    @Param('id', ParseIdPipe) id: string,
    @Param('danoId', ParseIdPipe) danoId: string,
    @InquilinoActual() yo: string,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<FotoPropiaDto> {
    return conMarca(
      respuesta,
      await this.arriendos.subirFoto(
        id,
        yo,
        { danoId },
        archivos?.foto?.[0],
        clave,
      ),
    );
  }

  // ---- Fotos ----

  @Get(':id/fotos')
  @ApiOperation({ summary: 'Las fotos del lugar, sin las de los daños' })
  @ApiOkResponse({ type: FotoPropiaDto, isArray: true })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  listarFotos(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<FotoPropiaDto[]> {
    return this.arriendos.listarFotos(id, yo);
  }

  @Post(':id/fotos')
  @ConFoto()
  @ApiOperation({
    summary: 'Guardar una foto del lugar',
    description: `Hasta ${MAXIMO_FOTOS}. Queda con la fecha en que se subió, no en la que se tomó.`,
  })
  @ApiCuerpoConArchivos(SubirFotoPropiaDto, { foto: `Obligatoria: ${FOTO}` })
  @ConClave(`${CERRADO}, DEMASIADAS_FOTOS`)
  @ApiCreatedResponse({ type: FotoPropiaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o FALTA_EL_ARCHIVO.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  async subirFoto(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() { espacio }: SubirFotoPropiaDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<FotoPropiaDto> {
    return conMarca(
      respuesta,
      await this.arriendos.subirFoto(
        id,
        yo,
        { espacio },
        archivos?.foto?.[0],
        clave,
      ),
    );
  }

  @Delete(':id/fotos/:fotoId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Borrar una foto, del lugar o de un daño',
    description: 'Es solo suya: se borra de verdad.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  @ApiConflictResponse({ description: `${CERRADO}.` })
  borrarFoto(
    @Param('id', ParseIdPipe) id: string,
    @Param('fotoId', ParseIdPipe) fotoId: string,
    @InquilinoActual() yo: string,
  ): Promise<void> {
    return this.arriendos.borrarFoto(id, fotoId, yo);
  }

  // ---- Invitar a quien arrienda ----

  @Post(':id/invitaciones')
  @ApiOperation({
    summary: 'Invitar a quien le arrienda',
    description:
      'Devuelve la dirección para compartir, que solo se muestra aquí y vale 14 días. Los pagos se comparten siempre; las fotos y los daños, solo si se escogen. Una abierta a la vez.',
  })
  @ApiCreatedResponse({ type: InvitacionCreadaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suyo.' })
  @ApiConflictResponse({
    description: `${CERRADO}, o YA_HAY_INVITACION (con \`invitacion_id\` en \`detalles\`).`,
  })
  invitar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() dto: InvitarDto,
  ): Promise<InvitacionCreadaDto> {
    return this.invitaciones.invitar(id, yo, dto);
  }

  @Get(':id/invitaciones/:invitacionId')
  @ApiOperation({
    summary: 'Una invitación y lo que propuso quien la tomó',
    description:
      'Con `estado` TOMADA trae `propuesta`: el nombre de quien la tomó, las condiciones, qué pagos aceptó y cómo quedaría la cuenta. Todavía no se ha creado nada.',
  })
  @ApiOkResponse({ type: InvitacionDetalleDto })
  @ApiNotFoundResponse({ description: 'No existe o no es suya.' })
  @ApiConflictResponse({ description: 'PROPUESTA_YA_NO_VALE.' })
  invitacion(
    @Param('id', ParseIdPipe) id: string,
    @Param('invitacionId', ParseIdPipe) invitacionId: string,
    @InquilinoActual() yo: string,
  ): Promise<InvitacionDetalleDto> {
    return this.invitaciones.detalle(id, invitacionId, yo);
  }

  @Post(':id/invitaciones/:invitacionId/anular')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Anular la invitación',
    description:
      'La dirección deja de abrir de inmediato. Si alguien ya la había tomado, se le avisa.',
  })
  @ApiOkResponse({ type: InvitacionArriendoDto })
  @ApiNotFoundResponse({ description: 'No existe o no es suya.' })
  @ApiConflictResponse({ description: 'INVITACION_YA_RESUELTA.' })
  anularInvitacion(
    @Param('id', ParseIdPipe) id: string,
    @Param('invitacionId', ParseIdPipe) invitacionId: string,
    @InquilinoActual() yo: string,
  ): Promise<InvitacionArriendoDto> {
    return this.invitaciones.anular(id, invitacionId, yo);
  }

  @Post(':id/invitaciones/:invitacionId/respuesta')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Decir si quien la tomó es quien le arrienda',
    description:
      'Con ES_QUIEN_ME_ARRIENDA se crea el contrato, vinculado a esta cuenta, y entran como aprobados los pagos que esa persona aceptó. Los demás se quedan como anotación. Con NO_ES no se crea nada y la invitación se cierra.',
  })
  @ApiOkResponse({ type: InvitacionDetalleDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({ description: 'No existe o no es suya.' })
  @ApiConflictResponse({
    description:
      'PROPUESTA_CAMBIO, DOCUMENTO_DE_OTRO_TIPO (escribieron tu número con otro tipo: pide que lo corrijan), PROPUESTA_YA_NO_VALE (con la `causa` en `detalles`) o INVITACION_YA_RESUELTA.',
  })
  responder(
    @Param('id', ParseIdPipe) id: string,
    @Param('invitacionId', ParseIdPipe) invitacionId: string,
    @InquilinoActual() yo: string,
    @Body() dto: ResponderInvitacionDto,
  ): Promise<InvitacionDetalleDto> {
    return this.invitaciones.responder(id, invitacionId, yo, dto);
  }
}
