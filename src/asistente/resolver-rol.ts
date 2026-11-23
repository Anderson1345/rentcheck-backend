import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { RolAsistente } from './herramientas/herramientas.tipos';

export interface IdsDelToken {
  arrendadorId?: string;
  inquilinoId?: string;
}

/**
 * El rol lo decide el servidor con lo que trae el token: solo arrendadorId → ARRENDADOR; solo inquilinoId
 * → INQUILINO; ambos → exige `rolSolicitado`. Un rol que el token no tiene es 400 ROL_REQUERIDO; sin ningún
 * id, 403. Nunca se toma un id del cuerpo.
 */
export function resolverRol(
  ids: IdsDelToken,
  rolSolicitado?: RolAsistente,
): RolAsistente {
  const esArrendador = Boolean(ids.arrendadorId);
  const esInquilino = Boolean(ids.inquilinoId);
  if (!esArrendador && !esInquilino) {
    throw new ForbiddenException({
      codigo: 'PROHIBIDO',
      mensaje: 'Tu sesión no puede usar el asistente.',
    });
  }
  const rolInvalido = () =>
    new BadRequestException({
      codigo: 'ROL_REQUERIDO',
      mensaje:
        'Indica con qué rol quieres usar el asistente (ARRENDADOR o INQUILINO), y debe ser uno que tu sesión tenga.',
    });

  if (esArrendador && esInquilino) {
    if (!rolSolicitado) throw rolInvalido();
    return rolSolicitado;
  }
  const rolDelToken: RolAsistente = esArrendador ? 'ARRENDADOR' : 'INQUILINO';
  if (rolSolicitado && rolSolicitado !== rolDelToken) throw rolInvalido();
  return rolDelToken;
}
