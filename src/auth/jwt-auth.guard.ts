import { type ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ayudaEnCurso } from '../ayudante/contexto';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  /** Con una ayuda en curso, `AyudanteGuard` ya comprobó la sesión y puso al dueño: repetirlo lo borraría (BK4 J3). */
  canActivate(contexto: ExecutionContext) {
    return ayudaEnCurso() !== null || super.canActivate(contexto);
  }
}
