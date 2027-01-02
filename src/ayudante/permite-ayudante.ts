import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { PermisoAyudante } from '@prisma/client';

export const ENCABEZADO_AYUDA = 'X-Ayudo-A';
export const PERMITE_AYUDANTE = 'permite_ayudante';

/** `SIEMPRE`: basta un acceso vivo, con cualquier permiso. */
export type PermisoDeRuta = PermisoAyudante | 'SIEMPRE';

/**
 * La ruta acepta a alguien que ayuda (BK4 J3). Sin esta marca, una petición con `X-Ayudo-A` recibe 403: no hace falta
 * cerrar nada a mano. Cada ruta nueva se anota además en `test/ayudante-rutas.datos.ts`.
 */
export const PermiteAyudante = (permiso: PermisoDeRuta) =>
  applyDecorators(
    SetMetadata(PERMITE_AYUDANTE, permiso),
    ApiHeader({
      name: ENCABEZADO_AYUDA,
      required: false,
      description: `Id del acceso, si quien pide le ayuda a otra persona${
        permiso === 'SIEMPRE' ? '' : ` con el permiso ${permiso}`
      }. 404 ACCESO_NO_ENCONTRADO si el acceso no sirve y 403 NO_LO_PUEDES_HACER si no tiene el permiso. Lo que no puede ver viene en null o no viene.`,
    }),
  );
