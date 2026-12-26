import {
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

/**
 * Para una ruta pública que con cuenta dice algo más (BK3 H4). El token pasa por las mismas comprobaciones de siempre
 * (`JwtStrategy`: firma, cuenta abierta, sesión no cerrada); uno que no sirve se trata como si no hubiera ninguno.
 */
@Injectable()
export class SesionOpcionalGuard extends JwtAuthGuard {
  handleRequest<Usuario>(error: Error | null, usuario: Usuario): Usuario {
    // Una falla de la base no es un token malo.
    if (error && !(error instanceof UnauthorizedException)) throw error;
    return usuario || (undefined as Usuario);
  }
}

/** La cuenta de quien busca, si la hay. La de quien arrienda no cuenta. Va detrás de `SesionOpcionalGuard`. */
export const InquilinoSiLoHay = createParamDecorator(
  (_dato: unknown, contexto: ExecutionContext): string | null =>
    contexto.switchToHttp().getRequest<{ user?: { inquilinoId?: string } }>()
      .user?.inquilinoId ?? null,
);
