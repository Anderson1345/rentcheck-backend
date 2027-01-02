import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { accesoNoEncontrado, noLoPuedesHacer } from './acceso-vivo';
import { empezarAAyudar } from './contexto';
import {
  ENCABEZADO_AYUDA,
  PERMITE_AYUDANTE,
  type PermisoDeRuta,
} from './permite-ayudante';

/**
 * La ÚNICA comprobación de quien ayuda (BK4 J3, R22). Corre en todas las rutas y antes que los guardias de cada
 * controlador. Sin el encabezado no hace nada, ni una consulta.
 *
 * Con el encabezado, primero mira la marca de la ruta: sin marca es 403 sin leer el acceso, así que ese 403 no dice si el
 * acceso existe. Después la sesión (401), el acceso (404) y el permiso (403). Solo entonces la petición actúa por el dueño:
 * `JwtAuthGuard` ve que ya se comprobó todo y no vuelve a escribir `request.user`.
 */
@Injectable()
export class AyudanteGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sesion: JwtAuthGuard,
    private readonly prisma: PrismaService,
  ) {}

  canActivate(contexto: ExecutionContext): boolean | Promise<boolean> {
    if (contexto.getType() !== 'http') return true;
    // Vacío también cuenta. Repetido, Node los une con coma: ya no es un id.
    const pedido = contexto.switchToHttp().getRequest<Request>().headers[
      ENCABEZADO_AYUDA.toLowerCase()
    ];
    return pedido === undefined || this.comprobar(contexto, pedido);
  }

  private async comprobar(
    contexto: ExecutionContext,
    pedido: string | string[],
  ): Promise<boolean> {
    const permiso = this.reflector.get<PermisoDeRuta | undefined>(
      PERMITE_AYUDANTE,
      contexto.getHandler(),
    );
    if (!permiso) throw noLoPuedesHacer();

    await this.sesion.canActivate(contexto);
    const { user } = contexto
      .switchToHttp()
      .getRequest<{ user?: { arrendadorId?: string } }>();
    if (!user?.arrendadorId) {
      throw new UnauthorizedException(
        'El token no corresponde a un Arrendador.',
      );
    }

    const acceso = isUUID(pedido)
      ? await this.prisma.accesoAyudante.findFirst({
          where: {
            id: pedido as string,
            ayudante_id: user.arrendadorId,
            aceptado_en: { not: null },
            quitado_en: null,
          },
          select: {
            id: true,
            arrendador_id: true,
            nombre: true,
            permisos: true,
          },
        })
      : null;
    if (!acceso) throw accesoNoEncontrado();
    if (permiso !== 'SIEMPRE' && !acceso.permisos.includes(permiso)) {
      throw noLoPuedesHacer();
    }

    empezarAAyudar({
      acceso_id: acceso.id,
      ayudante_id: user.arrendadorId,
      dueno_id: acceso.arrendador_id,
      nombre: acceso.nombre ?? '',
      permisos: acceso.permisos,
    });
    user.arrendadorId = acceso.arrendador_id;
    return true;
  }
}
