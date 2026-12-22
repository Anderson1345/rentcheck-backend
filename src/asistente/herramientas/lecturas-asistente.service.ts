import { Injectable } from '@nestjs/common';
import { contratoVinculadoDelInquilino } from '../../common/contrato-vinculado-inquilino';
import { PrismaService } from '../../prisma/prisma.service';

/** De quién y de qué es un contrato, para la etiqueta de un botón. */
export interface ReferenciaContrato {
  inquilino?: string;
  unidad: string;
  direccion: string;
}

const SELECT_LUGAR = {
  select: { nombre: true, inmueble: { select: { direccion: true } } },
} as const;

/**
 * Lecturas propias del asistente (IA2-BV5), con `select` explícito: solo lo que se le muestra a la persona, sin
 * cédula, teléfono, correo ni rutas, y sin firmar archivos. El dueño es SIEMPRE el id del token.
 */
@Injectable()
export class LecturasAsistenteService {
  constructor(private readonly prisma: PrismaService) {}

  /** El nombre sale de la copia del contrato, nunca del perfil global. Lo ajeno es null. */
  async contratoDelArrendador(
    arrendadorId: string,
    contratoId: string,
  ): Promise<ReferenciaContrato | null> {
    const c = await this.prisma.contrato.findFirst({
      where: {
        id: contratoId,
        unidad: { inmueble: { arrendador_id: arrendadorId } },
      },
      select: { inquilino_nombre: true, unidad: SELECT_LUGAR },
    });
    return c
      ? {
          inquilino: c.inquilino_nombre,
          unidad: c.unidad.nombre,
          direccion: c.unidad.inmueble.direccion,
        }
      : null;
  }

  /** Solo un contrato suyo, vinculado y no cancelado (404 en cualquier otro caso). */
  async contratoDelInquilino(
    inquilinoId: string,
    contratoId: string,
  ): Promise<ReferenciaContrato> {
    const c = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      { unidad: SELECT_LUGAR },
    );
    return { unidad: c.unidad.nombre, direccion: c.unidad.inmueble.direccion };
  }
}
