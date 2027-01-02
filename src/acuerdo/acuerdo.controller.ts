import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExcludeController,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ResponderPropuestaDto } from '../common/dto-respuesta-parte';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { deArrendador, deInquilino } from '../common/quien-mira';
import { ClaveIdempotencia } from '../idempotencia/clave-idempotencia.decorator';
import {
  ApiUnaSolaVez,
  conAvisoDeRepetido,
} from '../idempotencia/una-sola-vez';
import { cabecerasPublicas } from '../recibo/verificacion-html';
import { paginaVerificacionAcuerdo } from './acuerdo-html';
import { AcuerdoService } from './acuerdo.service';
import { DocumentoAcuerdoService } from './documento-acuerdo.service';
import {
  AceptarAcuerdoDto,
  AcuerdoDto,
  AcuerdosDelContratoDto,
  DocumentoAcuerdoDto,
  ProponerAcuerdoDto,
  VistaPreviaAcuerdoDto,
} from './dto/acuerdo.dto';

const Documentar = (
  summary: string,
  description: string,
  conflictos?: string,
) =>
  applyDecorators(
    ApiOperation({ summary, description }),
    ApiNotFoundResponse({
      description: 'El contrato o el acuerdo no existe o no es suyo.',
    }),
    ...(conflictos ? [ApiConflictResponse({ description: conflictos })] : []),
  );

const DEL_PLAN =
  'NO_SE_DEBE o DEUDA_CAMBIO (con la cuenta nueva en `detalles`), PAGO_POR_REVISAR, PAGO_EN_LINEA_EN_CURSO o CONTRATO_NO_ACTIVO.';
const BAD_REQUEST = {
  description: 'VALIDACION o CUOTAS_INVALIDAS (`detalles.total_centavos`).',
};

const Listar = () =>
  applyDecorators(
    Get(),
    Documentar(
      'Los acuerdos de pago del contrato y lo que se puede meter en uno',
      'Igual para los dos. Los acuerdos van del más reciente al más viejo, con sus cuotas y lo que ya cubrieron.',
    ),
    ApiOkResponse({ type: AcuerdosDelContratoDto }),
  );
const VistaPrevia = () =>
  applyDecorators(
    Post('vista-previa'),
    HttpCode(HttpStatus.OK),
    Documentar(
      'Cómo quedaría el acuerdo: cuotas, fechas y cuánto saldría cada mes',
      'No guarda nada. Las cuotas suman exactamente lo que se debe: no hay intereses.',
      DEL_PLAN,
    ),
    ApiOkResponse({ type: VistaPreviaAcuerdoDto }),
    ApiBadRequestResponse(BAD_REQUEST),
  );
const Proponer = () =>
  applyDecorators(
    Post(),
    Documentar(
      'Proponer un acuerdo, u otro plazo',
      'Lo propone cualquiera de los dos y no cambia nada hasta que el otro acepte. Solo hay una propuesta abierta: otra la reemplaza. Con un acuerdo vigente, la propuesta es un cambio: lleva todo lo que falta y el de antes sigue hasta que la acepten.',
    ),
    ApiUnaSolaVez(
      'la misma propuesta, sin otro aviso',
      `${DEL_PLAN} También INQUILINO_SIN_CUENTA. `,
    ),
    ApiCreatedResponse({ type: AcuerdoDto }),
    ApiBadRequestResponse(BAD_REQUEST),
  );
const Sobre = (
  ruta: string,
  ...textos: Parameters<typeof Documentar>
): MethodDecorator =>
  applyDecorators(
    Post(`:acuerdoId/${ruta}`),
    HttpCode(HttpStatus.OK),
    Documentar(...textos),
    ApiOkResponse({ type: AcuerdoDto }),
  );
const ACEPTAR = [
  'Aceptar el acuerdo',
  'Solo la otra parte, desde su cuenta y con `entiendo: true`. Queda vigente, sale el documento y, si había otro vigente, queda REEMPLAZADO.',
  'RESPONDE_LA_OTRA_PARTE, PROPUESTA_CERRADA, DEUDA_CAMBIO (con la cuenta nueva en `detalles`), PAGO_POR_REVISAR, PAGO_EN_LINEA_EN_CURSO o PRIMERA_CUOTA_VENCIDA.',
] as const;
const NO_ACEPTAR = [
  'No aceptar el acuerdo',
  'Solo la otra parte. La cuenta sigue igual. Para pedir otro plazo se propone uno nuevo.',
  'RESPONDE_LA_OTRA_PARTE o PROPUESTA_CERRADA.',
] as const;
const RETIRAR = [
  'Retirar una propuesta sin responder',
  'Solo quien la hizo.',
  'NO_ES_TU_PROPUESTA o PROPUESTA_CERRADA.',
] as const;
const TERMINAR = [
  'Terminar el acuerdo, o pedirlo',
  'Quien arrienda lo termina de una vez si hay una cuota vencida. En los demás casos queda pedido (`terminar_pedido_por`) y sigue vigente hasta que el otro acepte. Al terminar, lo que falta vuelve a sus meses y lo pagado se queda donde cubrió.',
  'ACUERDO_NO_VIGENTE, YA_SE_PIDIO, PAGO_POR_REVISAR o PAGO_EN_LINEA_EN_CURSO.',
] as const;
const RESPONDER_TERMINAR = [
  'Responder si se termina el acuerdo',
  'Solo la otra parte. Con NO_ACEPTO sigue vigente.',
  'ACUERDO_NO_VIGENTE, NADIE_LO_PIDIO, RESPONDE_LA_OTRA_PARTE, PAGO_POR_REVISAR o PAGO_EN_LINEA_EN_CURSO.',
] as const;
const Documento = () =>
  applyDecorators(
    Get(':acuerdoId/documento'),
    Documentar(
      'El documento del acuerdo (serie AP)',
      'Solo de uno aceptado. Se crea al aceptar y, si faltara, al pedirlo.',
    ),
    ApiOkResponse({ type: DocumentoAcuerdoDto }),
  );

@ApiTags('Acuerdos de pago')
@Controller('contratos/:id/acuerdos')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class AcuerdoArrendadorController {
  constructor(
    private readonly acuerdos: AcuerdoService,
    private readonly documentos: DocumentoAcuerdoService,
  ) {}

  @Listar()
  listar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<AcuerdosDelContratoDto> {
    return this.acuerdos.listar(id, deArrendador(yo));
  }

  @VistaPrevia()
  vistaPrevia(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Body() dto: ProponerAcuerdoDto,
  ): Promise<VistaPreviaAcuerdoDto> {
    return this.acuerdos.vistaPrevia(id, deArrendador(yo), dto);
  }

  @Proponer()
  async proponer(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
    @Body() dto: ProponerAcuerdoDto,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<AcuerdoDto> {
    return conAvisoDeRepetido(
      respuesta,
      await this.acuerdos.proponer(id, deArrendador(yo), dto, clave),
    );
  }

  @Sobre('aceptar', ...ACEPTAR)
  aceptar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @ArrendadorActual() yo: string,
    @Body() dto: AceptarAcuerdoDto,
  ): Promise<AcuerdoDto> {
    void dto;
    return this.acuerdos.aceptar(id, acuerdoId, deArrendador(yo));
  }

  @Sobre('no-aceptar', ...NO_ACEPTAR)
  noAceptar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @ArrendadorActual() yo: string,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.noAceptar(id, acuerdoId, deArrendador(yo));
  }

  @Sobre('retirar', ...RETIRAR)
  retirar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @ArrendadorActual() yo: string,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.retirar(id, acuerdoId, deArrendador(yo));
  }

  @Sobre('terminar', ...TERMINAR)
  terminar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @ArrendadorActual() yo: string,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.terminar(id, acuerdoId, deArrendador(yo));
  }

  @Sobre('terminar/respuesta', ...RESPONDER_TERMINAR)
  responderTerminar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @ArrendadorActual() yo: string,
    @Body() { respuesta }: ResponderPropuestaDto,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.responderTerminar(
      id,
      acuerdoId,
      deArrendador(yo),
      respuesta,
    );
  }

  @Documento()
  documento(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @ArrendadorActual() yo: string,
  ): Promise<DocumentoAcuerdoDto> {
    return this.documentos.pedir(id, acuerdoId, deArrendador(yo));
  }
}

@ApiTags('Acuerdos de pago')
@Controller('inquilino/contratos/:id/acuerdos')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class AcuerdoInquilinoController {
  constructor(
    private readonly acuerdos: AcuerdoService,
    private readonly documentos: DocumentoAcuerdoService,
  ) {}

  @Listar()
  listar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<AcuerdosDelContratoDto> {
    return this.acuerdos.listar(id, deInquilino(yo));
  }

  @VistaPrevia()
  vistaPrevia(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() dto: ProponerAcuerdoDto,
  ): Promise<VistaPreviaAcuerdoDto> {
    return this.acuerdos.vistaPrevia(id, deInquilino(yo), dto);
  }

  @Proponer()
  async proponer(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
    @Body() dto: ProponerAcuerdoDto,
    @ClaveIdempotencia() clave: string | undefined,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<AcuerdoDto> {
    return conAvisoDeRepetido(
      respuesta,
      await this.acuerdos.proponer(id, deInquilino(yo), dto, clave),
    );
  }

  @Sobre('aceptar', ...ACEPTAR)
  aceptar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @InquilinoActual() yo: string,
    @Body() dto: AceptarAcuerdoDto,
  ): Promise<AcuerdoDto> {
    void dto;
    return this.acuerdos.aceptar(id, acuerdoId, deInquilino(yo));
  }

  @Sobre('no-aceptar', ...NO_ACEPTAR)
  noAceptar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @InquilinoActual() yo: string,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.noAceptar(id, acuerdoId, deInquilino(yo));
  }

  @Sobre('retirar', ...RETIRAR)
  retirar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @InquilinoActual() yo: string,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.retirar(id, acuerdoId, deInquilino(yo));
  }

  @Sobre('terminar', ...TERMINAR)
  terminar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @InquilinoActual() yo: string,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.terminar(id, acuerdoId, deInquilino(yo));
  }

  @Sobre('terminar/respuesta', ...RESPONDER_TERMINAR)
  responderTerminar(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @InquilinoActual() yo: string,
    @Body() { respuesta }: ResponderPropuestaDto,
  ): Promise<AcuerdoDto> {
    return this.acuerdos.responderTerminar(
      id,
      acuerdoId,
      deInquilino(yo),
      respuesta,
    );
  }

  @Documento()
  documento(
    @Param('id', ParseIdPipe) id: string,
    @Param('acuerdoId', ParseIdPipe) acuerdoId: string,
    @InquilinoActual() yo: string,
  ): Promise<DocumentoAcuerdoDto> {
    return this.documentos.pedir(id, acuerdoId, deInquilino(yo));
  }
}

/** La que abre el QR del documento. Sin autenticación y fuera de Swagger, como la del recibo. */
@ApiExcludeController()
@Controller('verificar')
export class VerificacionAcuerdoController {
  constructor(private readonly documentos: DocumentoAcuerdoService) {}

  @Get('acuerdo-de-pago/:codigo')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async verificar(
    @Param('codigo') codigo: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const resultado = await this.documentos.verificar(codigo);
    respuesta
      .status(resultado === null ? 404 : 200)
      .set(cabecerasPublicas())
      .type('text/html; charset=utf-8')
      .send(paginaVerificacionAcuerdo(resultado));
  }
}
