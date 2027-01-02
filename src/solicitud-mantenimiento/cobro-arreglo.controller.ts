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
  Type,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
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
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ResponderPropuestaDto } from '../common/dto-respuesta-parte';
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
import { ApiCuerpoConArchivos } from '../servicio/api-factura';
import { CobroArregloService } from './cobro-arreglo.service';
import {
  PedirDescuentoDto,
  PerdonarCobroDto,
  ProponerCobroDto,
  VistaPreviaDescuentoDto,
  VistaPreviaDescuentoQueryDto,
} from './dto/cobro-arreglo.dto';
import {
  DetalleSolicitudArrendadorDto,
  DetalleSolicitudInquilinoDto,
} from './dto/solicitud-respuesta.dto';

const Documentar = (summary: string, description: string, conflictos: string) =>
  applyDecorators(
    ApiOperation({ summary, description }),
    ApiNotFoundResponse({
      description: 'El arreglo o la propuesta no existe o no es suya.',
    }),
    ApiConflictResponse({ description: conflictos }),
  );

/** Un cambio sobre un cobro que ya existe: responde 200 con el arreglo completo. */
const SobreUnCobro = (
  ruta: string,
  detalle: Type<unknown>,
  ...textos: Parameters<typeof Documentar>
) =>
  applyDecorators(
    Post(`:cobroId/${ruta}`),
    HttpCode(HttpStatus.OK),
    Documentar(...textos),
    ApiOkResponse({ type: detalle }),
  );

const RESPONDER = [
  'Aceptar o no la propuesta de la otra parte',
  'Solo la otra parte y desde su cuenta. Con ACEPTO, LO_PAGA_EL_INQUILINO pasa a ser un cobro aparte y SE_LE_DESCUENTA se reparte en los meses. Con NO_ACEPTO queda dicho que no estuvo de acuerdo: no se cobra ni se descuenta, y se puede proponer otro valor.',
  'RESPONDE_LA_OTRA_PARTE, PROPUESTA_CERRADA, CONTRATO_NO_ACTIVO o DESCUENTO_MUY_LARGO.',
] as const;
const RETIRAR = [
  'Retirar una propuesta sin responder',
  'Solo quien la hizo.',
  'NO_ES_TU_PROPUESTA o PROPUESTA_CERRADA.',
] as const;
const PERDONAR = [
  'Perdonar lo que falta de un cobro aceptado',
  'Solo quien arrienda y con `entiendo: true`: no se puede deshacer. Queda PERDONADO, con cuánto en `perdonado_centavos`. Lo ya pagado se queda pagado, con su recibo. No suma en Ingresos y deja de bloquear el paz y salvo. Si después se anula un pago de ese cobro, ese valor vuelve a deberse y lo perdonado sigue perdonado.',
  'PAGO_POR_REVISAR (`detalles.pago_id`), PAGO_EN_LINEA_EN_CURSO (se está pagando en línea), COBRO_EN_ACUERDO, NADA_POR_PERDONAR o ARREGLO_SIN_CONTRATO.',
] as const;
const QUITAR = [
  'Pedir que no se descuente lo que falta',
  'Lo pide cualquiera de los dos y no cambia nada hasta que el otro acepte. Lo de un mes pagado o vencido no se puede quitar.',
  'YA_SE_PIDIO o NADA_POR_QUITAR.',
] as const;
const RESPONDER_QUITAR = [
  'Aceptar o no que se quite lo que falta por descontar',
  'Solo la otra parte. Si no se había descontado nada, el cobro queda RETIRADO.',
  'NADIE_LO_PIDIO, RESPONDE_LA_OTRA_PARTE o NADA_POR_QUITAR.',
] as const;

@ApiTags('Solicitudes de Mantenimiento')
@Controller('solicitudes-mantenimiento/:id/cobros')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class CobroArregloArrendadorController {
  constructor(private readonly cobros: CobroArregloService) {}

  @Post()
  @Documentar(
    'Proponer que quien vive ahí pague una parte del arreglo',
    'Todo, la mitad u otro valor, nunca más que el costo. Quien vive ahí ve el costo, la factura y el motivo. No es deuda hasta que lo acepte desde su cuenta.',
    'ARREGLO_SIN_COSTO, SUPERA_EL_COSTO (`detalles.costo_centavos`), YA_HAY_UN_COBRO, INQUILINO_SIN_CUENTA, ARREGLO_SIN_CONTRATO o CONTRATO_NO_ACTIVO.',
  )
  @ApiCreatedResponse({ type: DetalleSolicitudArrendadorDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  proponer(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() dto: ProponerCobroDto,
  ) {
    return this.cobros.proponerCobro(id, arrendadorId, dto);
  }

  @SobreUnCobro('respuesta', DetalleSolicitudArrendadorDto, ...RESPONDER)
  responder(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() { respuesta }: ResponderPropuestaDto,
  ) {
    return this.cobros.responder(
      id,
      cobroId,
      deArrendador(arrendadorId),
      respuesta,
    );
  }

  @SobreUnCobro('retirar', DetalleSolicitudArrendadorDto, ...RETIRAR)
  retirar(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.cobros.retirar(id, cobroId, deArrendador(arrendadorId));
  }

  @SobreUnCobro('perdonar', DetalleSolicitudArrendadorDto, ...PERDONAR)
  @ApiBadRequestResponse({
    description: 'VALIDACION (también sin `entiendo`).',
  })
  perdonar(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() dto: PerdonarCobroDto,
  ) {
    void dto;
    return this.cobros.perdonar(id, cobroId, arrendadorId);
  }

  @SobreUnCobro('quitar-descuento', DetalleSolicitudArrendadorDto, ...QUITAR)
  quitar(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @ArrendadorActual() arrendadorId: string,
  ) {
    return this.cobros.pedirQuitarDescuento(
      id,
      cobroId,
      deArrendador(arrendadorId),
    );
  }

  @SobreUnCobro(
    'quitar-descuento/respuesta',
    DetalleSolicitudArrendadorDto,
    ...RESPONDER_QUITAR,
  )
  responderQuitar(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @ArrendadorActual() arrendadorId: string,
    @Body() { respuesta }: ResponderPropuestaDto,
  ) {
    return this.cobros.responderQuitarDescuento(
      id,
      cobroId,
      deArrendador(arrendadorId),
      respuesta,
    );
  }
}

@ApiTags('Solicitudes de Mantenimiento')
@Controller('inquilino/solicitudes/:id/cobros')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class CobroArregloInquilinoController {
  constructor(private readonly cobros: CobroArregloService) {}

  @Get('vista-previa')
  @Documentar(
    'Cómo se descontaría del arriendo un valor',
    'No guarda nada. Desde el primer mes sin pagar, hasta el 30 % del canon de cada mes.',
    'CONTRATO_NO_ACTIVO, ARREGLO_SIN_CONTRATO o DESCUENTO_MUY_LARGO.',
  )
  @ApiOkResponse({ type: VistaPreviaDescuentoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  vistaPrevia(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
    @Query() { valor_centavos }: VistaPreviaDescuentoQueryDto,
  ): Promise<VistaPreviaDescuentoDto> {
    return this.cobros.vistaPrevia(id, inquilinoId, valor_centavos);
  }

  @Post()
  @UseInterceptors(
    interceptorArchivosValidados(
      ['factura'],
      TIPOS_ARCHIVO_COMPROBANTE,
      TAMANO_MAXIMO_COMPROBANTE,
    ),
  )
  @Documentar(
    'Pedir que descuenten del arriendo un arreglo que ya pagó',
    'Con la factura y el valor. No cambia nada hasta que quien arrienda lo acepte.',
    'YA_HAY_UN_COBRO, CONTRATO_NO_ACTIVO, ARREGLO_SIN_CONTRATO, INQUILINO_SIN_CUENTA o DESCUENTO_MUY_LARGO.',
  )
  @ApiCuerpoConArchivos(PedirDescuentoDto, {
    factura: 'Obligatoria: JPEG, PNG o PDF de hasta 10 MB.',
  })
  @ApiCreatedResponse({ type: DetalleSolicitudInquilinoDto })
  @ApiBadRequestResponse({ description: 'VALIDACION o FALTA_LA_FACTURA.' })
  pedirDescuento(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() inquilinoId: string,
    @Body() dto: PedirDescuentoDto,
    @UploadedFiles() archivos: ArchivosPorCampo | undefined,
  ) {
    return this.cobros.pedirDescuento(
      id,
      inquilinoId,
      dto,
      archivos?.factura?.[0],
    );
  }

  @SobreUnCobro('respuesta', DetalleSolicitudInquilinoDto, ...RESPONDER)
  responder(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @InquilinoActual() inquilinoId: string,
    @Body() { respuesta }: ResponderPropuestaDto,
  ) {
    return this.cobros.responder(
      id,
      cobroId,
      deInquilino(inquilinoId),
      respuesta,
    );
  }

  @SobreUnCobro('retirar', DetalleSolicitudInquilinoDto, ...RETIRAR)
  retirar(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.cobros.retirar(id, cobroId, deInquilino(inquilinoId));
  }

  @SobreUnCobro('quitar-descuento', DetalleSolicitudInquilinoDto, ...QUITAR)
  quitar(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @InquilinoActual() inquilinoId: string,
  ) {
    return this.cobros.pedirQuitarDescuento(
      id,
      cobroId,
      deInquilino(inquilinoId),
    );
  }

  @SobreUnCobro(
    'quitar-descuento/respuesta',
    DetalleSolicitudInquilinoDto,
    ...RESPONDER_QUITAR,
  )
  responderQuitar(
    @Param('id', ParseIdPipe) id: string,
    @Param('cobroId', ParseIdPipe) cobroId: string,
    @InquilinoActual() inquilinoId: string,
    @Body() { respuesta }: ResponderPropuestaDto,
  ) {
    return this.cobros.responderQuitarDescuento(
      id,
      cobroId,
      deInquilino(inquilinoId),
      respuesta,
    );
  }
}
