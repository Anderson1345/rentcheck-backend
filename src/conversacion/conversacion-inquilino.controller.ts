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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { deInquilino } from '../common/quien-mira';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { CodigoDeAnuncioPipe } from '../portal/codigo-anuncio.pipe';
import { PortalActivoGuard } from '../portal/portal-activo';
import { ConversacionService } from './conversacion.service';
import {
  CancelarVisita,
  Cerrar,
  CompartirWhatsapp,
  ConClaveIdempotencia,
  Conflicto,
  ConflictoAlEscribir,
  Escribir,
  Escritura,
  Listar,
  MarcarLeida,
  NoEsta,
  VerDetalle,
} from './documentar';
import {
  ConversacionDeQuienBuscaDto,
  DetalleDeQuienBuscaDto,
  MensajeDto,
  PaginaDeQuienBuscaDto,
} from './dto/conversacion.dto';
import {
  DetalleQueryDto,
  EscogerHorarioDto,
  EscribirMensajeDto,
  ListaDeQuienBuscaQueryDto,
  MarcarLeidaDto,
  PreguntarDto,
} from './dto/entrada.dto';
import { LeerConversacionesService } from './leer-conversaciones.service';
import {
  MAXIMO_ABIERTAS,
  MAXIMO_NUEVAS_AL_DIA,
  PreguntarService,
} from './preguntar.service';
import { VisitaService } from './visita/visita.service';

@ApiTags('Conversaciones')
@Controller('portal/anuncios/:codigo/preguntar')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class PreguntarController {
  constructor(private readonly preguntas: PreguntarService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ConClaveIdempotencia()
  @ApiOperation({
    summary: 'Preguntar por un anuncio',
    description:
      'Abre la conversación con quien arrienda, que ve el primer nombre y lo que se cuenta aquí. Una por persona y anuncio.',
  })
  @ApiCreatedResponse({ type: ConversacionDeQuienBuscaDto })
  @ApiBadRequestResponse({
    description: 'VALIDACION o IDEMPOTENCY_KEY_INVALIDA.',
  })
  @ApiNotFoundResponse({
    description:
      'NO_ENCONTRADO: no existe, ya no se ve o no se le puede preguntar.',
  })
  @Conflicto(
    'YA_PREGUNTASTE: `detalles.conversacion_id` y `detalles.estado` (ABIERTA o CERRADA) dicen cuál es la que ya hay.',
    'LA_BLOQUEASTE: hay que quitar primero el bloqueo que uno mismo puso.',
    'SOLICITUD_EN_PROCESO: la misma clave sigue en proceso.',
  )
  @ApiTooManyRequestsResponse({
    description: `MAXIMO_DE_CONVERSACIONES: hasta ${MAXIMO_ABIERTAS} abiertas. MAXIMO_DE_PREGUNTAS_HOY: hasta ${MAXIMO_NUEVAS_AL_DIA} nuevas al día. DEMASIADAS_SOLICITUDES: espera un minuto.`,
  })
  async preguntar(
    @Param('codigo', CodigoDeAnuncioPipe) codigo: string,
    @Body() dto: PreguntarDto,
    @InquilinoActual() yo: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<ConversacionDeQuienBuscaDto> {
    const { valor, repetido } = await this.preguntas.preguntar(
      codigo,
      yo,
      dto,
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return valor;
  }
}

@ApiTags('Conversaciones')
@Controller('inquilino/conversaciones')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class ConversacionInquilinoController {
  constructor(
    private readonly conversaciones: ConversacionService,
    private readonly visitas: VisitaService,
    private readonly lector: LeerConversacionesService,
  ) {}

  @Get()
  @Listar(
    'Los lugares por los que preguntaste: el del último mensaje, primero. De a 30.',
  )
  @ApiOkResponse({ type: PaginaDeQuienBuscaDto })
  listar(
    @Query() query: ListaDeQuienBuscaQueryDto,
    @InquilinoActual() yo: string,
  ): Promise<PaginaDeQuienBuscaDto> {
    return this.lector.listaDeQuienBusca(yo, query);
  }

  @Get(':id')
  @VerDetalle()
  @ApiOkResponse({ type: DetalleDeQuienBuscaDto })
  @NoEsta('La conversación')
  ver(
    @Param('id', ParseIdPipe) id: string,
    @Query() query: DetalleQueryDto,
    @InquilinoActual() yo: string,
  ): Promise<DetalleDeQuienBuscaDto> {
    return this.lector.detalleDeQuienBusca(id, yo, query);
  }

  @Post(':id/mensajes')
  @Escribir()
  @ApiCreatedResponse({ type: MensajeDto })
  @NoEsta('La conversación')
  async escribir(
    @Param('id', ParseIdPipe) id: string,
    @Body() { texto }: EscribirMensajeDto,
    @InquilinoActual() yo: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<MensajeDto> {
    const { valor, repetido } = await this.conversaciones.escribir(
      id,
      deInquilino(yo),
      texto,
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return valor;
  }

  @Post(':id/leida')
  @MarcarLeida()
  @ApiOkResponse({ type: ConversacionDeQuienBuscaDto })
  @NoEsta('La conversación')
  async marcarLeida(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: MarcarLeidaDto,
    @InquilinoActual() yo: string,
  ): Promise<ConversacionDeQuienBuscaDto> {
    await this.conversaciones.marcarLeida(id, deInquilino(yo), dto);
    return this.lector.unaDeQuienBusca(id, yo);
  }

  @Post(':id/whatsapp')
  @CompartirWhatsapp()
  @ApiOkResponse({ type: ConversacionDeQuienBuscaDto })
  @NoEsta('La conversación')
  async compartirWhatsapp(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<ConversacionDeQuienBuscaDto> {
    await this.conversaciones.compartirWhatsapp(id, deInquilino(yo));
    return this.lector.unaDeQuienBusca(id, yo);
  }

  @Post(':id/cerrar')
  @Cerrar()
  @ApiOkResponse({ type: ConversacionDeQuienBuscaDto })
  @NoEsta('La conversación')
  async cerrar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<ConversacionDeQuienBuscaDto> {
    await this.conversaciones.cerrar(id, deInquilino(yo));
    return this.lector.unaDeQuienBusca(id, yo);
  }

  @Post(':id/visitas/:visitaId/escoger')
  @Escritura()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Escoger un horario y confirmar la visita',
    description:
      'Desde aquí, y solo mientras siga confirmada, `visita.lugar` dice la dirección, cómo se llama el lugar y quién recibe. Repetir el mismo horario no hace nada.',
  })
  @ApiOkResponse({ type: ConversacionDeQuienBuscaDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @NoEsta('La visita')
  @ConflictoAlEscribir(
    'VISITA_YA_CAMBIO: se reemplazó, se canceló o ya se respondió.',
    'HORARIO_NO_PROPUESTO: no es de los que propusieron.',
    'HORARIO_YA_PASO: ya pasó.',
  )
  async escoger(
    @Param('id', ParseIdPipe) id: string,
    @Param('visitaId', ParseIdPipe) visitaId: string,
    @Body() { horario }: EscogerHorarioDto,
    @InquilinoActual() yo: string,
  ): Promise<ConversacionDeQuienBuscaDto> {
    await this.visitas.escoger(id, visitaId, yo, horario);
    return this.lector.unaDeQuienBusca(id, yo);
  }

  @Post(':id/visitas/:visitaId/ninguno-sirve')
  @Escritura()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Decir que ningún horario sirve',
    description: 'Quien arrienda puede proponer otros. Repetirlo no hace nada.',
  })
  @ApiOkResponse({ type: ConversacionDeQuienBuscaDto })
  @NoEsta('La visita')
  @ConflictoAlEscribir(
    'VISITA_YA_CAMBIO: se reemplazó, se canceló o ya se confirmó.',
  )
  async ningunoSirve(
    @Param('id', ParseIdPipe) id: string,
    @Param('visitaId', ParseIdPipe) visitaId: string,
    @InquilinoActual() yo: string,
  ): Promise<ConversacionDeQuienBuscaDto> {
    await this.visitas.ningunoSirve(id, visitaId, yo);
    return this.lector.unaDeQuienBusca(id, yo);
  }

  @Post(':id/visitas/:visitaId/cancelar')
  @CancelarVisita()
  @ApiOkResponse({ type: ConversacionDeQuienBuscaDto })
  @NoEsta('La visita')
  async cancelarVisita(
    @Param('id', ParseIdPipe) id: string,
    @Param('visitaId', ParseIdPipe) visitaId: string,
    @InquilinoActual() yo: string,
  ): Promise<ConversacionDeQuienBuscaDto> {
    await this.visitas.cancelar(id, visitaId, deInquilino(yo));
    return this.lector.unaDeQuienBusca(id, yo);
  }
}
