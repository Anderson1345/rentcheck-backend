import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, RolSolicitante } from '@prisma/client';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { PrismaService } from '../prisma/prisma.service';
import {
  HechosQueryDto,
  LIMITE_HECHOS_POR_DEFECTO,
  PaginaHechosDto,
} from './dto/hechos.dto';
import {
  codificarCursorHecho,
  decodificarCursorHecho,
} from './hecho-cursor.util';
import { soloLoQueVe } from './hecho.tipos';

const SELECT_HECHO = {
  id: true,
  secuencia: true,
  tipo: true,
  actor: true,
  medio: true,
  ocurrido_en: true,
  pago_id: true,
  solicitud_id: true,
  documento_emitido_id: true,
  incremento_id: true,
  prorroga_id: true,
  antes: true,
  despues: true,
} as const satisfies Prisma.HechoSelect;

@Injectable()
export class HechoService {
  constructor(private readonly prisma: PrismaService) {}

  async deArrendador(
    contratoId: string,
    arrendadorId: string,
    query: HechosQueryDto,
  ): Promise<PaginaHechosDto> {
    await exigirContratoDelArrendador(this.prisma, arrendadorId, contratoId);
    return this.pagina(
      { contrato_id: contratoId, ...soloLoQueVe(RolSolicitante.ARRENDADOR) },
      query,
    );
  }

  async deInquilino(
    contratoId: string,
    inquilinoId: string,
    query: HechosQueryDto,
  ): Promise<PaginaHechosDto> {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    return this.pagina(
      { contrato_id: contratoId, ...soloLoQueVe(RolSolicitante.INQUILINO) },
      query,
    );
  }

  /** Del más nuevo al más viejo; a igual instante, el último que se escribió va primero. */
  private async pagina(
    filtro: Prisma.HechoWhereInput,
    query: HechosQueryDto,
  ): Promise<PaginaHechosDto> {
    const limite = query.limite ?? LIMITE_HECHOS_POR_DEFECTO;
    const posicion =
      query.cursor === undefined ? null : decodificarCursorHecho(query.cursor);
    if (query.cursor !== undefined && !posicion) {
      throw new BadRequestException({
        codigo: 'VALIDACION',
        mensaje: 'Los datos enviados no son válidos.',
        detalles: ['cursor no es válido'],
      });
    }
    const filas = await this.prisma.hecho.findMany({
      where: {
        ...filtro,
        ...(posicion
          ? {
              OR: [
                { ocurrido_en: { lt: posicion.ocurrido_en } },
                {
                  ocurrido_en: posicion.ocurrido_en,
                  secuencia: { lt: posicion.secuencia },
                },
              ],
            }
          : {}),
      },
      select: SELECT_HECHO,
      orderBy: [{ ocurrido_en: 'desc' }, { secuencia: 'desc' }],
      take: limite + 1,
    });
    const pagina = filas.slice(0, limite);
    const ultimo = pagina.at(-1);
    return {
      items: pagina.map(({ secuencia, antes, despues, ...hecho }) => {
        void secuencia;
        return {
          ...hecho,
          antes: antes as object | null,
          despues: despues as object | null,
        };
      }),
      siguiente_cursor:
        filas.length > limite && ultimo ? codificarCursorHecho(ultimo) : null,
    };
  }
}
