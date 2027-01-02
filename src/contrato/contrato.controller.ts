import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { RolSolicitante } from '@prisma/client';
import type { Request } from 'express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PermiteAyudante } from '../ayudante/permite-ayudante';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { EstadoCuentaDto } from '../common/dto-estado-cuenta';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import {
  CAMPOS_CORREGIR_CONTRATO,
  CAMPOS_CORREGIR_INQUILINO,
  validarCamposDeCorreccion,
} from './campos-correccion';
import { ContratoService } from './contrato.service';
import { CorreccionContratoService } from './correccion-contrato.service';
import { AvisoNoRenovacionService } from './aviso-no-renovacion.service';
import { AvisoNoRenovacionDto } from './dto/aviso-no-renovacion.dto';
import { TerminacionAnticipadaService } from './terminacion-anticipada.service';
import { DocumentoContratoService } from './documento-contrato.service';
import { AplicarIncrementoDto } from './dto/aplicar-incremento.dto';
import { ContratoListaDto } from './dto/contrato-lista.dto';
import { CorregirContratoDto } from './dto/corregir-contrato.dto';
import { CorregirInquilinoContratoDto } from './dto/corregir-inquilino-contrato.dto';
import { CrearContratoDto } from './dto/crear-contrato.dto';
import { ProrrogarContratoDto } from './dto/prorrogar-contrato.dto';
import { SolicitarTerminacionAnticipadaDto } from './dto/solicitar-terminacion-anticipada.dto';
import {
  VistaPreviaIncrementoDto,
  VistaPreviaIncrementoQueryDto,
  VistaPreviaPrimerCobroDto,
  VistaPreviaPrimerCobroQueryDto,
  VistaPreviaProrrogaDto,
  VistaPreviaProrrogaQueryDto,
} from './dto/vista-previa.dto';

@ApiTags('Contratos')
@Controller('contratos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ContratoController {
  constructor(
    private readonly contratoService: ContratoService,
    private readonly correccionService: CorreccionContratoService,
    private readonly documentoContratoService: DocumentoContratoService,
    private readonly terminacionService: TerminacionAnticipadaService,
    private readonly avisoService: AvisoNoRenovacionService,
  ) {}

  @PermiteAyudante('SIEMPRE')
  @Get()
  @ApiOperation({ summary: 'Listar contratos del arrendador autenticado' })
  @ApiOkResponse({
    description:
      'Lista de contratos con su unidad e inquilino relacionados y su estado de pago guardado (`estado_pago`).',
    type: [ContratoListaDto],
  })
  listar(@ArrendadorActual() arrendadorId: string) {
    return this.contratoService.listar(arrendadorId);
  }

  // Antes de las rutas con :id, para que "vista-previa-primer-cobro" no se lea como un id.
  @PermiteAyudante('CONTRATOS')
  @Get('vista-previa-primer-cobro')
  @ApiOperation({
    summary:
      'Vista previa del primer cobro de un contrato nuevo (solo lectura)',
    description:
      'El primer período que tendría un contrato con esos datos, con la misma regla de GET /contratos/:id/estado-cuenta. No lee ni escribe ningún contrato.',
  })
  @ApiOkResponse({ type: VistaPreviaPrimerCobroDto })
  @ApiBadRequestResponse({ description: 'Parámetro inválido (VALIDACION).' })
  vistaPreviaPrimerCobro(
    @Query() consulta: VistaPreviaPrimerCobroQueryDto,
  ): VistaPreviaPrimerCobroDto {
    return this.contratoService.vistaPreviaPrimerCobro(consulta);
  }

  @PermiteAyudante('SIEMPRE')
  @Get(':id')
  @ApiOperation({ summary: 'Obtener el detalle de un contrato por ID' })
  @ApiOkResponse({
    description:
      'Detalle completo del contrato e historial de incrementos IPC.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  async encontrarUno(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    const contrato = await this.contratoService.encontrarUno(id, arrendadorId);
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    return contrato;
  }

  @PermiteAyudante('PAGOS')
  @Get(':id/estado-cuenta')
  @ApiOperation({ summary: 'Obtener el estado de cuenta de un contrato' })
  @ApiOkResponse({
    type: EstadoCuentaDto,
    description: 'Estado de pago derivado y períodos calculados.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  async obtenerEstadoCuenta(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    const estadoCuenta = await this.contratoService.obtenerEstadoCuenta(
      id,
      arrendadorId,
    );
    if (!estadoCuenta) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    return estadoCuenta;
  }

  @PermiteAyudante('CONTRATOS')
  @Patch(':id')
  @ApiOperation({
    summary: 'Corregir los términos de un contrato sin vincular',
    description:
      'Mientras el inquilino NO haya vinculado el contrato (y sin incrementos, prórrogas, pagos ni terminación solicitada), corrige canon, día de pago, forma de pago, datos de recaudo, depósito, garantías (datos_fiador_o_poliza), condiciones particulares (condicionesParticularesTexto) y fechas. Mismas validaciones que al crear; si cambian las fechas se valida el traslape con la unidad (sin contar este contrato) y el estado pasa a PROGRAMADO o ACTIVO según la fecha de inicio. No se pueden cambiar la unidad, el inquilino por id, la plantilla, el estado ni el código. Si algún valor cambia, se genera una NUEVA versión de CONTRATO_ORIGINAL (la anterior no se toca); si la generación falla, la corrección queda aplicada y `documento` es null (usa POST /contratos/:id/documentos/regenerar). Sin cambios reales responde 200 sin versión nueva. Un cambio después de vincular es un otrosí. Cuerpo opcional `confirmar_supera_tope` (boolean): en vivienda, si el canon nuevo supera el tope legal calculado con el avalúo del inmueble, se rechaza con 409 CANON_SUPERA_TOPE_LEGAL salvo que se envíe `true` (no es un campo corregible: solo no cuenta para SIN_CAMPOS).',
  })
  @ApiOkResponse({
    description:
      'El contrato (misma forma que GET /contratos/:id, sin codigo_acceso) más `documento`: la versión del original generada ({ id, tipo, version, hash_sha256, generado_en, url_firmada }) o null.',
  })
  @ApiBadRequestResponse({
    description:
      'VALIDACION, SIN_CAMPOS, CAMPO_NO_EDITABLE o DEPOSITO_NO_PERMITIDO_VIVIENDA.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'CONTRATO_YA_VINCULADO, CONTRATO_NO_EDITABLE, TRASLAPE_DE_CONTRATOS o CANON_SUPERA_TOPE_LEGAL (el canon nuevo supera el tope legal de la vivienda; `detalles` trae `tope_centavos` y `canon_centavos`; se repite con `confirmar_supera_tope: true`).',
  })
  corregir(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: CorregirContratoDto,
    @Req() peticion: Request,
    @ArrendadorActual() arrendadorId: string,
  ) {
    validarCamposDeCorreccion(peticion.body, CAMPOS_CORREGIR_CONTRATO);
    return this.correccionService.corregirTerminos(id, arrendadorId, dto);
  }

  @PermiteAyudante('CONTRATOS')
  @Patch(':id/inquilino')
  @ApiOperation({
    summary:
      'Corregir los datos del inquilino escritos en un contrato sin vincular',
    description:
      'Corrige nombre, teléfono y/o cédula tal como los escribió el arrendador (nombre y teléfono sin espacios sobrantes y no vacíos; cédula normalizada de 5 a 20 caracteres o, si se sabe el tipo de documento, según ese tipo). La identidad es `tipo_documento` y `cedula` juntos: cambiar cualquiera de los dos es cambiar de persona. Si llega uno solo, el otro es el que ya tenía el contrato. Nunca modifica el perfil global de la persona. Si cambia la cédula, el contrato se reasigna a la identidad de esa cédula (se crea si no existe, se reutiliza sin tocarla si existe; la respuesta es idéntica en los dos casos) y el código de acceso se regenera: el anterior deja de servir y el nuevo (formato RC-AB3D-9KPX) viaja en `codigo_acceso`. Cambiar solo nombre o teléfono no regenera el código. Si el contrato se registró sin cédula, agregarla (y solo eso) se permite aunque ya esté vinculado o tenga pagos; vinculado, no cambia de cuenta ni de código. Mismas condiciones de edición y misma generación de PDF (nueva versión de CONTRATO_ORIGINAL si cambia el nombre o la cédula) que PATCH /contratos/:id.',
  })
  @ApiOkResponse({
    description:
      'El contrato (misma forma que GET /contratos/:id) más `documento`, y `codigo_acceso` { codigo, expira_en } solo si se regeneró.',
  })
  @ApiBadRequestResponse({
    description:
      'INQUILINO_DATOS_INVALIDOS, SIN_CAMPOS, CAMPO_NO_EDITABLE, DOCUMENTO_INVALIDO, DOCUMENTO_SIN_NUMERO o cédula inválida.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description: 'CONTRATO_YA_VINCULADO o CONTRATO_NO_EDITABLE.',
  })
  corregirInquilino(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: CorregirInquilinoContratoDto,
    @Req() peticion: Request,
    @ArrendadorActual() arrendadorId: string,
  ) {
    validarCamposDeCorreccion(peticion.body, CAMPOS_CORREGIR_INQUILINO);
    return this.correccionService.corregirInquilino(id, arrendadorId, dto);
  }

  @PermiteAyudante('CONTRATOS')
  @Get(':id/incremento/vista-previa')
  @ApiOperation({
    summary: 'Vista previa del incremento anual (solo lectura)',
    description:
      'Cómo quedaría el canon si el incremento se aplicara hoy: canon actual y nuevo, porcentaje y fecha efectiva (hoy en Bogotá), más el tope legal del canon de la vivienda (tope_canon_centavos, supera_tope_legal y advertencias_tope, calculados con el canon nuevo; null/false/[] si no hay tope). Mismas reglas, mismos errores y mismos códigos que POST /contratos/:id/aplicar-incremento; no escribe nada (ni contrato, ni documento, ni otrosí, ni alerta).',
  })
  @ApiOkResponse({ type: VistaPreviaIncrementoDto })
  @ApiBadRequestResponse({
    description:
      'PORCENTAJE_SUPERIOR_AL_IPC (vivienda), CANON_SUPERA_MAXIMO o parámetro inválido (VALIDACION).',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'CONTRATO_NO_ACTIVO, INCREMENTO_ANTES_DE_12_MESES o IPC_NO_CONFIGURADO.',
  })
  vistaPreviaIncremento(
    @Param('id', ParseIdPipe) id: string,
    @Query() consulta: VistaPreviaIncrementoQueryDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.contratoService.vistaPreviaIncremento(
      id,
      arrendadorId,
      consulta,
    );
  }

  @PermiteAyudante('CONTRATOS')
  @Get(':id/prorroga/vista-previa')
  @ApiOperation({
    summary: 'Vista previa de la prórroga (solo lectura)',
    description:
      'La nueva fecha de fin si el contrato se prorrogara hoy (por defecto, por el término inicial). Mismas reglas, mismos errores y mismos códigos que POST /contratos/:id/prorrogar; no escribe nada (ni contrato, ni prórroga, ni documento, ni otrosí, ni alerta).',
  })
  @ApiOkResponse({ type: VistaPreviaProrrogaDto })
  @ApiBadRequestResponse({ description: 'Parámetro inválido (VALIDACION).' })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description: 'CONTRATO_NO_ACTIVO o PRORROGA_FUERA_DE_VENTANA.',
  })
  vistaPreviaProrroga(
    @Param('id', ParseIdPipe) id: string,
    @Query() consulta: VistaPreviaProrrogaQueryDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.contratoService.vistaPreviaProrroga(id, arrendadorId, consulta);
  }

  @PermiteAyudante('CONTRATOS')
  @Post(':id/aplicar-incremento')
  @ApiOperation({
    summary: 'Aplicar el incremento anual del canon',
    description:
      'Solo si pasaron 12 meses desde el último incremento (o desde el inicio). Usa el IPC del año calendario anterior; en vivienda el porcentaje no puede superarlo. No cambia la fecha de fin. Genera el otrosí de incremento (documento nuevo; el contrato original no se toca). Cuerpo opcional `confirmar_supera_tope` (boolean): si el canon nuevo supera el tope legal de la vivienda, se rechaza con 409 CANON_SUPERA_TOPE_LEGAL salvo que se envíe `true`.',
  })
  @ApiCreatedResponse({
    description:
      'Contrato con el canon nuevo e incremento registrado. En un arriendo que ya existía trae `genera_otrosi: false`.',
  })
  @ApiBadRequestResponse({
    description:
      'PORCENTAJE_SUPERIOR_AL_IPC (vivienda), CANON_SUPERA_MAXIMO o cuerpo inválido (VALIDACION).',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'CONTRATO_NO_ACTIVO, INCREMENTO_ANTES_DE_12_MESES, IPC_NO_CONFIGURADO, INCREMENTO_YA_APLICADO o CANON_SUPERA_TOPE_LEGAL (el canon nuevo supera el tope legal de la vivienda; `detalles` trae `tope_centavos` y `canon_centavos`; se repite con `confirmar_supera_tope: true`).',
  })
  aplicarIncremento(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: AplicarIncrementoDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.contratoService.aplicarIncremento(id, arrendadorId, dto);
  }

  @PermiteAyudante('CONTRATOS')
  @Post(':id/prorrogar')
  @ApiOperation({
    summary: 'Prorrogar el contrato',
    description:
      'Solo dentro de los 90 días previos al vencimiento. Alarga la fecha de fin (por defecto, por el término inicial) sin cambiar el canon, registra la prórroga y genera el otrosí de prórroga (documento nuevo; el contrato original no se toca).',
  })
  @ApiCreatedResponse({
    description:
      'Contrato con la nueva fecha de fin y prórroga registrada. En un arriendo que ya existía trae `genera_otrosi: false`.',
  })
  @ApiBadRequestResponse({ description: 'Cuerpo inválido (VALIDACION).' })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'CONTRATO_NO_ACTIVO, PRORROGA_FUERA_DE_VENTANA o PRORROGA_YA_APLICADA.',
  })
  prorrogar(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: ProrrogarContratoDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.contratoService.prorrogar(id, arrendadorId, dto);
  }

  @Get(':id/documentos')
  @ApiOperation({
    summary: 'Listar las versiones de documentos del contrato',
    description:
      'Contrato original y un otrosí por cada incremento y prórroga, ordenados por versión, con hash SHA-256 (nulo solo en documentos heredados) y URL firmada temporal (null si el archivo no está disponible).',
  })
  @ApiOkResponse({
    description:
      'Lista de { id, tipo, version, generado_en, hash_sha256, url_firmada }.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  listarDocumentos(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.documentoContratoService.listar(id, arrendadorId);
  }

  @Post(':id/documentos/regenerar')
  @ApiOperation({
    summary: 'Generar los documentos del contrato que falten',
    description:
      'Idempotente. Genera solo lo que falta (el contrato original y un otrosí por cada incremento o prórroga sin documento); nunca sobrescribe ni borra documentos existentes. El original se reconstruye con los términos originales (canon y fecha de fin antes de incrementos y prórrogas).',
  })
  @ApiCreatedResponse({
    description:
      '{ generados: [{ tipo, version }], ya_existian: n } (y `genera_otrosi: false` en un arriendo que ya existía, donde no se genera nada). Si un documento no puede generarse, 500 DOCUMENTO_NO_GENERADO con los ya generados en detalles.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  regenerarDocumentos(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.documentoContratoService.regenerar(id, arrendadorId);
  }

  @PermiteAyudante('CONTRATOS')
  @Post(':id/aviso-no-renovacion')
  @ApiOperation({
    summary: 'Dar aviso de no renovación',
    description:
      'Con aviso vigente, al llegar la fecha de fin el contrato vence; sin aviso se prorroga automáticamente (D-1). Solo con el contrato ACTIVO y antes de su último día.',
  })
  @ApiCreatedResponse({
    description: 'Contrato con el resumen `aviso_no_renovacion`.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description: 'CONTRATO_NO_ACTIVO, AVISO_FUERA_DE_PLAZO o AVISO_YA_DADO.',
  })
  darAvisoNoRenovacion(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: AvisoNoRenovacionDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.avisoService.dar(
      id,
      { unidad: { inmueble: { arrendador_id: arrendadorId } } },
      RolSolicitante.ARRENDADOR,
      arrendadorId,
      dto.motivo,
    );
  }

  @PermiteAyudante('CONTRATOS')
  @Post(':id/cancelar-aviso-no-renovacion')
  @ApiOperation({
    summary: 'Cancelar el aviso de no renovación propio',
    description:
      'Solo quien dio el aviso, con el contrato ACTIVO y antes de su último día.',
  })
  @ApiCreatedResponse({
    description: 'Contrato con el resumen `aviso_no_renovacion`.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description: 'CONTRATO_NO_ACTIVO, AVISO_FUERA_DE_PLAZO o AVISO_NO_DADO.',
  })
  cancelarAvisoNoRenovacion(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.avisoService.cancelar(
      id,
      { unidad: { inmueble: { arrendador_id: arrendadorId } } },
      RolSolicitante.ARRENDADOR,
      arrendadorId,
    );
  }

  @Post(':id/cancelar-programado')
  @ApiOperation({
    summary: 'Cancelar un contrato programado',
    description:
      'Solo un contrato PROGRAMADO (fecha de inicio futura). No borra nada: pasa a CANCELADO y su rango queda libre para nuevos contratos.',
  })
  @ApiCreatedResponse({ description: 'Contrato con estado CANCELADO.' })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({ description: 'CONTRATO_NO_PROGRAMADO.' })
  cancelarProgramado(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.contratoService.cancelarProgramado(id, arrendadorId);
  }

  @Post(':id/regenerar-codigo')
  @ApiOperation({ summary: 'Regenerar el código de acceso de un contrato' })
  @ApiOkResponse({ description: 'Código de acceso regenerado exitosamente.' })
  @ApiNotFoundResponse({
    description:
      'Contrato no encontrado, no pertenece al arrendador o no tiene código de acceso.',
  })
  regenerarCodigo(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.contratoService.regenerarCodigo(id, arrendadorId);
  }

  @PermiteAyudante('CONTRATOS')
  @Post()
  @ApiOperation({
    summary: 'Crear un contrato',
    description:
      'Cuerpo opcional `confirmar_supera_tope` (boolean): en vivienda, si el canon supera el tope legal calculado con el avalúo del inmueble, el contrato se rechaza con 409 CANON_SUPERA_TOPE_LEGAL salvo que se envíe `true`. Sin avalúo no hay tope y nada cambia. Si la unidad tiene un anuncio, se cierra: las demás conversaciones quedan en «Ya se arrendó» y sus visitas se cancelan. Con `conversacion_id` (opcional), quien preguntó puede verlo y aceptarlo desde esa conversación, sin escribir el código.',
  })
  @ApiCreatedResponse({
    description:
      'Contrato creado exitosamente, incluyendo su código de acceso generado.',
  })
  @ApiNotFoundResponse({
    description:
      'La unidad, el inquilino o la conversación no existen o no pertenecen al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'La unidad ya tiene un contrato activo, o CANON_SUPERA_TOPE_LEGAL (vivienda cuyo canon supera el tope legal calculado con el avalúo del inmueble; `detalles` trae `tope_centavos` y `canon_centavos`; se repite con `confirmar_supera_tope: true`). Con `conversacion_id`: NO_PUEDES_ESCRIBIR (está cerrada o ya no se le puede escribir a esa persona), CONVERSACION_DE_OTRA_UNIDAD o CONVERSACION_CON_CONTRATO (`detalles.contrato_id`).',
  })
  crear(
    @Body() dto: CrearContratoDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.contratoService.crear(dto, arrendadorId);
  }

  @Post(':id/solicitar-terminacion-anticipada')
  @ApiOperation({
    summary: 'Solicitar la terminación anticipada (mutuo acuerdo)',
    description:
      'Requiere motivo y fecha efectiva (entre hoy y la fecha de fin, sin ser anterior al inicio). La confirma el inquilino; quien solicita puede cancelar mientras no esté confirmada.',
  })
  @ApiCreatedResponse({
    description: 'Contrato con el resumen `terminacion_anticipada`.',
  })
  @ApiBadRequestResponse({
    description: 'FECHA_EFECTIVA_INVALIDA o cuerpo inválido.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description: 'CONTRATO_NO_ACTIVO o TERMINACION_YA_SOLICITADA.',
  })
  solicitarTerminacionAnticipada(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: SolicitarTerminacionAnticipadaDto,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.terminacionService.solicitar(
      id,
      { unidad: { inmueble: { arrendador_id: arrendadorId } } },
      RolSolicitante.ARRENDADOR,
      arrendadorId,
      dto.motivo,
      dto.fecha_efectiva,
    );
  }

  @Post(':id/confirmar-terminacion-anticipada')
  @ApiOperation({
    summary: 'Confirmar la terminación anticipada solicitada por el inquilino',
    description:
      'Solo puede confirmar la contraparte de quien solicitó. Con fecha efectiva de hoy el contrato termina de inmediato; con fecha futura sigue activo hasta esa fecha.',
  })
  @ApiCreatedResponse({
    description: 'Contrato con el resumen `terminacion_anticipada`.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'CONTRATO_NO_ACTIVO, TERMINACION_NO_SOLICITADA o TERMINACION_YA_CONFIRMADA.',
  })
  confirmarTerminacionAnticipada(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.terminacionService.confirmar(
      id,
      { unidad: { inmueble: { arrendador_id: arrendadorId } } },
      RolSolicitante.ARRENDADOR,
      arrendadorId,
    );
  }

  @Post(':id/cancelar-terminacion-anticipada')
  @ApiOperation({
    summary: 'Cancelar la solicitud de terminación anticipada propia',
    description:
      'Solo quien solicitó, y solo mientras no esté confirmada (una vez confirmada es irreversible).',
  })
  @ApiCreatedResponse({
    description: 'Contrato con el resumen `terminacion_anticipada`.',
  })
  @ApiNotFoundResponse({
    description: 'Contrato no encontrado o no pertenece al arrendador.',
  })
  @ApiConflictResponse({
    description:
      'CONTRATO_NO_ACTIVO, TERMINACION_NO_SOLICITADA o TERMINACION_YA_CONFIRMADA.',
  })
  cancelarTerminacionAnticipada(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.terminacionService.cancelar(
      id,
      { unidad: { inmueble: { arrendador_id: arrendadorId } } },
      RolSolicitante.ARRENDADOR,
      arrendadorId,
    );
  }
}
