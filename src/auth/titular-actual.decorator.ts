import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { RolSolicitante } from '@prisma/client';
import type { Titular } from '../legal/aceptacion-politica';

interface RequestConUsuario {
  user?: { arrendadorId?: string; inquilinoId?: string };
}

/** La cuenta que hace la petición, de cualquiera de los dos roles. Va detrás de `JwtAuthGuard`. */
export const TitularActual = createParamDecorator(
  (_dato: unknown, contexto: ExecutionContext): Titular => {
    const usuario = contexto
      .switchToHttp()
      .getRequest<RequestConUsuario>().user;
    if (usuario?.arrendadorId) {
      return { rol: RolSolicitante.ARRENDADOR, id: usuario.arrendadorId };
    }
    if (usuario?.inquilinoId) {
      return { rol: RolSolicitante.INQUILINO, id: usuario.inquilinoId };
    }
    throw new UnauthorizedException('El token no corresponde a una cuenta.');
  },
);
