import {
  applyDecorators,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RolSolicitante } from '@prisma/client';
import {
  ArrendadorActual,
  ArrendadorGuard,
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../auth/auth.module';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { PortalActivoGuard } from '../portal/portal-activo';
import { BloqueoService } from './bloqueo.service';
import { BloqueoDto } from './dto/bloqueo.dto';

const { ARRENDADOR, INQUILINO } = RolSolicitante;

const Bloquear = (noEsta: string) =>
  applyDecorators(
    HttpCode(HttpStatus.OK),
    ApiOperation({
      summary: 'Bloquear a la otra persona',
      description:
        'Ninguna de las dos le puede escribir a la otra, en ninguna conversación. A la otra persona no se le dice. Repetirlo no hace nada.',
    }),
    ApiOkResponse({ type: BloqueoDto }),
    ApiNotFoundResponse({ description: noEsta }),
  );
const Quitar = (noEsta: string) =>
  applyDecorators(
    ApiOperation({
      summary: 'Quitar el bloqueo que tú pusiste',
      description:
        'Solo el tuyo: si la otra persona también bloqueó, siguen sin poder escribirse. Sin bloqueo no hace nada.',
    }),
    ApiOkResponse({ type: BloqueoDto, example: { bloqueado: false } }),
    ApiNotFoundResponse({ description: noEsta }),
  );

const SIN_CONVERSACION =
  'La conversación no existe o es de otras personas, o el portal está apagado.';
const SIN_ANUNCIO =
  'No hay un anuncio con ese código, o el portal está apagado.';

@ApiTags('Reportes y bloqueos')
@Controller('conversaciones/:id/bloqueo')
@UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class BloqueoArrendadorController {
  constructor(private readonly bloqueos: BloqueoService) {}

  @Post()
  @Bloquear(SIN_CONVERSACION)
  bloquear(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<BloqueoDto> {
    return this.bloqueos.porConversacion(id, ARRENDADOR, yo, true);
  }

  @Delete()
  @Quitar(SIN_CONVERSACION)
  quitar(
    @Param('id', ParseIdPipe) id: string,
    @ArrendadorActual() yo: string,
  ): Promise<BloqueoDto> {
    return this.bloqueos.porConversacion(id, ARRENDADOR, yo, false);
  }
}

@ApiTags('Reportes y bloqueos')
@Controller('inquilino/conversaciones/:id/bloqueo')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class BloqueoInquilinoController {
  constructor(private readonly bloqueos: BloqueoService) {}

  @Post()
  @Bloquear(SIN_CONVERSACION)
  bloquear(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<BloqueoDto> {
    return this.bloqueos.porConversacion(id, INQUILINO, yo, true);
  }

  @Delete()
  @Quitar(SIN_CONVERSACION)
  quitar(
    @Param('id', ParseIdPipe) id: string,
    @InquilinoActual() yo: string,
  ): Promise<BloqueoDto> {
    return this.bloqueos.porConversacion(id, INQUILINO, yo, false);
  }
}

/** Quien busca, sin haber preguntado: a quien publicó lo conoce solo por su anuncio. */
@ApiTags('Reportes y bloqueos')
@Controller('portal/anuncios/:codigo/bloqueo')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class BloqueoPorAnuncioController {
  constructor(private readonly bloqueos: BloqueoService) {}

  @Post()
  @Bloquear(SIN_ANUNCIO)
  bloquear(
    @Param('codigo') codigo: string,
    @InquilinoActual() yo: string,
  ): Promise<BloqueoDto> {
    return this.bloqueos.porAnuncio(codigo, yo, true);
  }

  @Delete()
  @Quitar(SIN_ANUNCIO)
  quitar(
    @Param('codigo') codigo: string,
    @InquilinoActual() yo: string,
  ): Promise<BloqueoDto> {
    return this.bloqueos.porAnuncio(codigo, yo, false);
  }
}
