import {
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import {
  ArrendadorActual,
  ArrendadorGuard,
  JwtAuthGuard,
} from '../../auth/auth.module';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe';
import { PortalActivoGuard } from '../../portal/portal-activo';
import { PrismaService } from '../../prisma/prisma.service';
import { montoEnPesos } from '../../recibo/formato-recibo';
import { tituloArmado } from '../anuncio-publico';
import { urlDelAnuncio } from '../publico/codigo-de-anuncio';
import { queIncluye } from '../publico/texto-del-anuncio';
import { totalAlMes } from '../total-al-mes';
import { faltanDelLugar, SELECT_LUGAR } from '../visibilidad';
import { pdfLetrero } from './letrero-pdf';

export class LetreroQueryDto {
  @ApiPropertyOptional({
    enum: ['si', 'no'],
    default: 'no',
    description:
      'Si lleva el total al mes. Impreso no cambia: si cambias el arriendo, imprime otro.',
  })
  @IsOptional()
  @IsIn(['si', 'no'])
  precio?: 'si' | 'no';
}

@ApiTags('Anuncios')
@Controller('anuncios/:id/letrero.pdf')
@UseGuards(PortalActivoGuard, JwtAuthGuard, ArrendadorGuard)
@ApiBearerAuth()
export class LetreroController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary: 'El letrero «Se arrienda» para imprimir',
    description:
      'Una hoja carta en blanco y negro con un código QR que abre la página del anuncio. Sin celular, nombre ni dirección. Se hace al pedirlo y no se guarda.',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiBadRequestResponse({ description: 'VALIDACION.' })
  @ApiNotFoundResponse({
    description:
      'El anuncio no existe o es de otra persona, o el portal está apagado.',
  })
  @ApiConflictResponse({
    description:
      'ANUNCIO_CERRADO, o ANUNCIO_INCOMPLETO (`detalles.faltan`) si se pide el precio y falta algo de la ficha para saber el total.',
  })
  async letrero(
    @Param('id', ParseIdPipe) id: string,
    @Query() { precio }: LetreroQueryDto,
    @ArrendadorActual() arrendadorId: string,
  ): Promise<StreamableFile> {
    const anuncio = await this.prisma.anuncio.findFirst({
      where: { id, arrendador_id: arrendadorId },
      select: {
        codigo: true,
        cerrado_en: true,
        unidad: { select: SELECT_LUGAR },
      },
    });
    if (!anuncio) throw new NotFoundException('Anuncio no encontrado');
    if (anuncio.cerrado_en !== null) {
      throw new ConflictException({
        codigo: 'ANUNCIO_CERRADO',
        mensaje:
          'Este anuncio ya se cerró. Puedes publicar la unidad otra vez.',
      });
    }
    const { unidad, codigo } = anuncio;
    const faltan = precio === 'si' ? faltanDelLugar(unidad) : [];
    if (faltan.length > 0) {
      throw new ConflictException({
        codigo: 'ANUNCIO_INCOMPLETO',
        mensaje: 'Falta algo en la ficha para saber cuánto se paga al mes.',
        detalles: { faltan },
      });
    }
    const alMes = totalAlMes(unidad);
    return new StreamableFile(
      pdfLetrero({
        // El armado y no el que escribió: se lee de lejos y no trae nada de nadie.
        que: tituloArmado(unidad.tipo, unidad.numero_habitaciones),
        precio:
          precio === 'si'
            ? {
                valor: montoEnPesos(alMes.total_centavos),
                incluye: queIncluye(alMes),
              }
            : null,
        url: urlDelAnuncio(codigo),
      }),
      {
        type: 'application/pdf',
        disposition: `attachment; filename="letrero-${codigo}.pdf"`,
      },
    );
  }
}
