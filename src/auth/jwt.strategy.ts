import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { RolSolicitante } from '@prisma/client';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { SesionService } from './sesion.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly sesiones: SesionService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  /** La firma ya está comprobada. Una lectura por clave primaria dice si la cuenta sigue abierta y el token, vigente. */
  async validate(payload: { id?: string; inquilinoId?: string; iat?: number }) {
    const { id, inquilinoId, iat } = payload;
    const vigentes = await Promise.all([
      !id ||
        this.sesiones.sigueVigente({ rol: RolSolicitante.ARRENDADOR, id }, iat),
      !inquilinoId ||
        this.sesiones.sigueVigente(
          { rol: RolSolicitante.INQUILINO, id: inquilinoId },
          iat,
        ),
    ]);
    if (vigentes.includes(false)) {
      throw new UnauthorizedException();
    }
    return { ...payload, arrendadorId: id };
  }
}
