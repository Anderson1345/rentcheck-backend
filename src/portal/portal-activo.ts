import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';

/** Activo si falta la variable; solo `PORTAL_ACTIVO=no` lo apaga. */
export function portalActivo(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.PORTAL_ACTIVO?.trim().toLowerCase() !== 'no';
}

/** En todo controlador del portal, y ANTES que los de sesión: apagado, la ruta responde como si no existiera. */
@Injectable()
export class PortalActivoGuard implements CanActivate {
  canActivate(): boolean {
    if (!portalActivo()) throw new NotFoundException();
    return true;
  }
}
