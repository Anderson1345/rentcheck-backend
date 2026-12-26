import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  InquilinoActual,
  InquilinoGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import { CuerpoEstrictoPipe } from '../../common/pipes/cuerpo-estricto.pipe';
import { PortalActivoGuard } from '../portal-activo';
import { EntenderDto, EntendidoDto } from './dto';
import { EntenderService } from './entender.service';

const POR_MINUTO = 20;

@ApiTags('Portal')
@Controller('portal/entender')
@UseGuards(PortalActivoGuard, JwtAuthGuard, InquilinoGuard)
@ApiBearerAuth()
export class EntenderController {
  constructor(private readonly entender: EntenderService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({
    summary: '«Dilo con tus palabras»: de un texto a los filtros',
    description:
      'No busca ni guarda nada: la persona revisa los filtros y decide. Las reglas del servidor entienden lo más común; la IA solo ayuda con lo que falte, si está encendida, y sin ella responde igual. Nunca trae un valor que la persona no escribió.',
  })
  @ApiBody({ type: EntenderDto })
  @ApiOkResponse({ type: EntendidoDto })
  @ApiBadRequestResponse({
    description:
      'VALIDACION: sin texto, con más de 300 letras o campos de más.',
  })
  @ApiTooManyRequestsResponse({
    description: `DEMASIADAS_SOLICITUDES: más de ${POR_MINUTO} por minuto.`,
  })
  entenderTexto(
    @Body(new CuerpoEstrictoPipe(EntenderDto)) { texto }: { texto: string },
    @InquilinoActual() inquilinoId: string,
  ): Promise<EntendidoDto> {
    return this.entender.entender(texto, inquilinoId);
  }
}
