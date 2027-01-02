import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { CuerpoEstrictoPipe } from '../common/pipes/cuerpo-estricto.pipe';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { deArrendador, deInquilino } from '../common/quien-mira';
import { CodigoDeAnuncioPipe } from '../portal/codigo-anuncio.pipe';
import { PortalActivoGuard } from '../portal/portal-activo';
import {
  OpinionDelArriendoDto,
  OpinionDelLugarDto,
  OpinionesDelLugarDto,
  OpinionesDeQuienArriendaDto,
  OpinionesDeQuienViveDto,
  ResponderOpinionDto,
} from './dto';
import { OpinionService } from './opinion.service';

const PUBLICAS_POR_MINUTO = 60;

/** El parámetro no es una clase: un campo de más responde 400 en vez de perderse callado. */
type DelLugar = { [P in keyof OpinionDelLugarDto]: OpinionDelLugarDto[P] };
type DelArriendo = {
  [P in keyof OpinionDelArriendoDto]: OpinionDelArriendoDto[P];
};

const SinContrato = (ademas = '') =>
  ApiNotFoundResponse({
    description: `El arriendo no existe o no es suyo.${ademas}`,
  });

const Ver = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Las opiniones de un arriendo que terminó',
      description:
        'Si se puede opinar y hasta cuándo, lo que escribiste y, cuando salga, lo de la otra parte. Antes de que salgan, nada aquí dice si la otra parte ya opinó.',
    }),
    SinContrato(),
  );

const Guardar = (dto: new () => object) =>
  applyDecorators(
    HttpCode(HttpStatus.OK),
    ApiBody({ type: dto }),
    ApiOperation({
      summary: 'Enviar mi opinión, o cambiarla antes de que salga',
      description:
        'Salen juntas: cuando están las dos, o a los 14 días de la primera. Cada envío reemplaza las cinco respuestas: la que no llega queda sin responder. Enviar lo mismo otra vez no hace nada. Una opinión que llega cuando la otra ya salió, sale de una vez.',
    }),
    ApiBadRequestResponse({
      description: 'VALIDACION, o SIN_RESPUESTAS: las cinco vienen vacías.',
    }),
    SinContrato(),
    ApiConflictResponse({
      description:
        'SIGUE_EN_CURSO, SIN_CUENTA, MUY_CORTO o PASO_EL_PLAZO (los mismos de `por_que_no`). OPINION_YA_SALIO: ya no se cambia, pero se puede retirar. OPINION_RETIRADA: no se puede volver a opinar.',
    }),
  );

const Retirar = () =>
  applyDecorators(
    HttpCode(HttpStatus.OK),
    ApiOperation({
      summary: 'Retirar mi opinión',
      description:
        'Antes o después de salir. Deja de verse en todas partes, con su respuesta, y no se puede volver a opinar de este arriendo. Repetirlo no hace nada.',
    }),
    SinContrato(' O SIN_OPINION: no ha opinado.'),
  );

@ApiTags('Opiniones')
@Controller('contratos/:id/opinion')
@UseGuards(JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class OpinionController {
  constructor(private readonly opiniones: OpinionService) {}

  @Get()
  @Ver()
  @ApiOkResponse({ type: OpinionesDeQuienArriendaDto })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<OpinionesDeQuienArriendaDto> {
    return this.opiniones.deQuienArrienda(id, yo);
  }

  @Post()
  @Guardar(OpinionDelArriendoDto)
  @ApiOkResponse({ type: OpinionesDeQuienArriendaDto })
  async guardar(
    @Param('id', ParseIdPipe) id: string,
    @Body(new CuerpoEstrictoPipe(OpinionDelArriendoDto)) dto: DelArriendo,
    @ArrendadorActual() yo: string,
  ): Promise<OpinionesDeQuienArriendaDto> {
    await this.opiniones.guardar(id, deArrendador(yo), dto);
    return this.opiniones.deQuienArrienda(id, yo);
  }

  @Post('retirar')
  @Retirar()
  @ApiOkResponse({ type: OpinionesDeQuienArriendaDto })
  async retirar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<OpinionesDeQuienArriendaDto> {
    await this.opiniones.retirar(id, deArrendador(yo));
    return this.opiniones.deQuienArrienda(id, yo);
  }

  @Post('respuesta')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Responder lo que opinaron del lugar',
    description:
      'Una sola vez, y sale en público. No se puede cambiar. El mismo texto otra vez no hace nada.',
  })
  @ApiOkResponse({ type: OpinionesDeQuienArriendaDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION, o TEXTO_CON_DATOS: `detalles.campos[0].trae` dice qué trae (CELULAR, CORREO, WEB, DIRECCION).',
  })
  @SinContrato(' O SIN_OPINION: no hay una opinión que se pueda responder.')
  @ApiConflictResponse({ description: 'YA_RESPONDISTE.' })
  async responder(
    @Param('id', ParseIdPipe) id: string,
    @Body() { texto }: ResponderOpinionDto,
    @ArrendadorActual() yo: string,
  ): Promise<OpinionesDeQuienArriendaDto> {
    await this.opiniones.responder(id, yo, texto);
    return this.opiniones.deQuienArrienda(id, yo);
  }
}

@ApiTags('Opiniones')
@Controller('inquilino/contratos/:id/opinion')
@UseGuards(JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class OpinionInquilinoController {
  constructor(private readonly opiniones: OpinionService) {}

  @Get()
  @Ver()
  @ApiOkResponse({ type: OpinionesDeQuienViveDto })
  ver(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<OpinionesDeQuienViveDto> {
    return this.opiniones.deQuienVive(id, yo);
  }

  @Post()
  @Guardar(OpinionDelLugarDto)
  @ApiOkResponse({ type: OpinionesDeQuienViveDto })
  async guardar(
    @Param('id', ParseIdPipe) id: string,
    @Body(new CuerpoEstrictoPipe(OpinionDelLugarDto)) dto: DelLugar,
    @InquilinoActual() yo: string,
  ): Promise<OpinionesDeQuienViveDto> {
    await this.opiniones.guardar(id, deInquilino(yo), dto);
    return this.opiniones.deQuienVive(id, yo);
  }

  @Post('retirar')
  @Retirar()
  @ApiOkResponse({ type: OpinionesDeQuienViveDto })
  async retirar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<OpinionesDeQuienViveDto> {
    await this.opiniones.retirar(id, deInquilino(yo));
    return this.opiniones.deQuienVive(id, yo);
  }
}

@ApiTags('Portal')
@Controller('portal/anuncios')
@UseGuards(PortalActivoGuard)
export class OpinionesDelLugarController {
  constructor(private readonly opiniones: OpinionService) {}

  @Get(':codigo/opiniones')
  @Throttle({ default: { limit: PUBLICAS_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Lo que opinan del lugar quienes vivieron ahí, sin cuenta',
    description:
      'Son del lugar: siguen ahí aunque se publique otro anuncio. Sin nombres ni fechas, y con lo que respondió quien arrienda.',
  })
  @ApiOkResponse({ type: OpinionesDelLugarDto })
  @ApiNotFoundResponse({
    description:
      'Lo mismo que el anuncio. ANUNCIO_ARRENDADO: ya se arrendó. NO_ENCONTRADO: no existe, ya no se ve o el portal está apagado.',
  })
  @ApiTooManyRequestsResponse({
    description: `DEMASIADAS_SOLICITUDES: más de ${PUBLICAS_POR_MINUTO} por minuto desde la misma dirección.`,
  })
  delAnuncio(
    @Param('codigo', CodigoDeAnuncioPipe) codigo: string,
  ): Promise<OpinionesDelLugarDto> {
    return this.opiniones.delAnuncio(codigo);
  }
}
