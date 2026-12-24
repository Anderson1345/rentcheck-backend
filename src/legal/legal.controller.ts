import { Controller, Get, Header, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { cabecerasPublicas } from '../recibo/verificacion-html';
import { urlBasePublica } from '../recibo/recibo.util';
import {
  POLITICA_ES_BORRADOR,
  POLITICA_VIGENTE_DESDE,
  VERSION_POLITICA,
} from './politica';
import { paginaPolitica } from './politica-html';

export class VersionPoliticaDto {
  /** La que hay que enviar al aceptar. */
  @ApiProperty({ example: '2026-12-24' })
  version!: string;

  @ApiProperty({ example: '2026-12-24' })
  vigente_desde!: string;

  /** true mientras el texto no esté revisado. */
  @ApiProperty()
  borrador!: boolean;

  /** Página pública con el texto completo. */
  @ApiProperty()
  url!: string;
}

/** Política de datos personales (BK1 F5): pública, sin sesión y sin datos de nadie. */
@ApiTags('Legal')
@Controller('legal/politica')
export class LegalController {
  constructor(private readonly config: ConfigService) {}

  private variable(nombre: string): string | null {
    return this.config.get<string>(nombre)?.trim() || null;
  }

  @Get()
  @ApiOperation({ summary: 'Política de datos personales (página)' })
  @ApiProduces('text/html')
  @ApiOkResponse({ description: 'Página HTML.', schema: { type: 'string' } })
  @Header('Content-Type', 'text/html; charset=utf-8')
  pagina(@Res({ passthrough: true }) respuesta: Response): string {
    respuesta.set(cabecerasPublicas());
    return paginaPolitica({
      nombre: this.variable('RESPONSABLE_DATOS_NOMBRE'),
      correo: this.variable('RESPONSABLE_DATOS_CORREO'),
    });
  }

  @Get('version')
  @ApiOperation({ summary: 'Versión vigente de la política' })
  @ApiOkResponse({ type: VersionPoliticaDto })
  version(): VersionPoliticaDto {
    return {
      version: VERSION_POLITICA,
      vigente_desde: POLITICA_VIGENTE_DESDE,
      borrador: POLITICA_ES_BORRADOR,
      url: `${urlBasePublica()}/legal/politica`,
    };
  }
}
