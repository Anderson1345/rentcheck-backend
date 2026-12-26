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
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { deArrendador } from '../common/quien-mira';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import { PortalActivoGuard } from '../portal/portal-activo';
import { ConversacionService } from './conversacion.service';
import {
  CancelarVisita,
  Cerrar,
  CompartirWhatsapp,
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
  ConversacionDeQuienArriendaDto,
  DetalleDeQuienArriendaDto,
  MensajeDto,
  PaginaDeQuienArriendaDto,
} from './dto/conversacion.dto';
import {
  DetalleQueryDto,
  EscribirMensajeDto,
  ListaDeQuienArriendaQueryDto,
  MarcarLeidaDto,
  ProponerVisitaDto,
} from './dto/entrada.dto';
import { LeerConversacionesService } from './leer-conversaciones.service';
import { VisitaService } from './visita/visita.service';

@ApiTags('Conversaciones')
@Controller('conversaciones')
@UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class ConversacionController {
  constructor(
    private readonly conversaciones: ConversacionService,
    private readonly visitas: VisitaService,
    private readonly lector: LeerConversacionesService,
  ) {}

  @Get()
  @Listar(
    'Quienes preguntaron por tus anuncios: por anuncio, el más nuevo primero, y en cada uno por orden de llegada. De a 30.',
  )
  @ApiOkResponse({ type: PaginaDeQuienArriendaDto })
  listar(
    @Query() query: ListaDeQuienArriendaQueryDto,
    @ArrendadorActual() yo: string,
  ): Promise<PaginaDeQuienArriendaDto> {
    return this.lector.listaDeQuienArrienda(yo, query);
  }

  @Get(':id')
  @VerDetalle()
  @ApiOkResponse({ type: DetalleDeQuienArriendaDto })
  @NoEsta('La conversación')
  ver(
    @Param('id', ParseIdPipe) id: string,
    @Query() query: DetalleQueryDto,
    @ArrendadorActual() yo: string,
  ): Promise<DetalleDeQuienArriendaDto> {
    return this.lector.detalleDeQuienArrienda(id, yo, query);
  }

  @Post(':id/mensajes')
  @Escribir()
  @ApiCreatedResponse({ type: MensajeDto })
  @NoEsta('La conversación')
  async escribir(
    @Param('id', ParseIdPipe) id: string,
    @Body() { texto }: EscribirMensajeDto,
    @ArrendadorActual() yo: string,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<MensajeDto> {
    const { valor, repetido } = await this.conversaciones.escribir(
      id,
      deArrendador(yo),
      texto,
      clave,
    );
    if (repetido) respuesta.setHeader('Idempotent-Replayed', 'true');
    return valor;
  }

  @Post(':id/leida')
  @MarcarLeida()
  @ApiOkResponse({ type: ConversacionDeQuienArriendaDto })
  @NoEsta('La conversación')
  async marcarLeida(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: MarcarLeidaDto,
    @ArrendadorActual() yo: string,
  ): Promise<ConversacionDeQuienArriendaDto> {
    await this.conversaciones.marcarLeida(id, deArrendador(yo), dto);
    return this.lector.unaDeQuienArrienda(id, yo);
  }

  @Post(':id/whatsapp')
  @CompartirWhatsapp()
  @ApiOkResponse({ type: ConversacionDeQuienArriendaDto })
  @NoEsta('La conversación')
  async compartirWhatsapp(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<ConversacionDeQuienArriendaDto> {
    await this.conversaciones.compartirWhatsapp(id, deArrendador(yo));
    return this.lector.unaDeQuienArrienda(id, yo);
  }

  @Post(':id/cerrar')
  @Cerrar()
  @ApiOkResponse({ type: ConversacionDeQuienArriendaDto })
  @NoEsta('La conversación')
  async cerrar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<ConversacionDeQuienArriendaDto> {
    await this.conversaciones.cerrar(id, deArrendador(yo));
    return this.lector.unaDeQuienArrienda(id, yo);
  }

  @Post(':id/visitas')
  @Escritura()
  @ApiOperation({
    summary: 'Proponer una visita',
    description:
      'Proponer otra vez reemplaza la anterior, aunque ya estuviera confirmada, y se le avisa a quien busca. Quien busca no ve quién recibe hasta que confirme. `visita.con_otra_visita` dice a cuáles horarios ya tienes otra.',
  })
  @ApiCreatedResponse({ type: ConversacionDeQuienArriendaDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION, o HORARIOS_INVALIDOS: repetidos, antes de una hora o después de 30 días.',
  })
  @NoEsta('La conversación')
  @ConflictoAlEscribir()
  async proponer(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: ProponerVisitaDto,
    @ArrendadorActual() yo: string,
  ): Promise<ConversacionDeQuienArriendaDto> {
    await this.visitas.proponer(id, yo, dto);
    return this.lector.unaDeQuienArrienda(id, yo);
  }

  @Post(':id/visitas/:visitaId/cancelar')
  @CancelarVisita()
  @ApiOkResponse({ type: ConversacionDeQuienArriendaDto })
  @NoEsta('La visita')
  async cancelarVisita(
    @Param('id', ParseIdPipe) id: string,
    @Param('visitaId', ParseIdPipe) visitaId: string,
    @ArrendadorActual() yo: string,
  ): Promise<ConversacionDeQuienArriendaDto> {
    await this.visitas.cancelar(id, visitaId, deArrendador(yo));
    return this.lector.unaDeQuienArrienda(id, yo);
  }

  @Post(':id/visitas/:visitaId/no-vino')
  @Escritura()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Decir que no vino',
    description:
      'Solo quien arrienda, con la visita confirmada y después de la hora. Repetirlo no hace nada.',
  })
  @ApiOkResponse({ type: ConversacionDeQuienArriendaDto })
  @NoEsta('La visita')
  @Conflicto(
    'VISITA_SIN_PASAR: todavía no es la hora.',
    'VISITA_YA_CAMBIO: no está confirmada.',
  )
  async noVino(
    @Param('id', ParseIdPipe) id: string,
    @Param('visitaId', ParseIdPipe) visitaId: string,
    @ArrendadorActual() yo: string,
  ): Promise<ConversacionDeQuienArriendaDto> {
    await this.visitas.noVino(id, visitaId, yo);
    return this.lector.unaDeQuienArrienda(id, yo);
  }
}
