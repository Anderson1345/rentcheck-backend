import { AsyncLocalStorage } from 'node:async_hooks';
import type { PermisoAyudante } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';

/** Quién ayuda en esta petición y por cuál acceso. Sale siempre de la base, nunca de lo que mande la app. */
export interface AyudaEnCurso {
  acceso_id: string;
  /** La cuenta de quien ayuda. */
  ayudante_id: string;
  /** Por quién actúa: el `arrendadorId` de la petición. */
  dueno_id: string;
  /** Cómo le dice el dueño. */
  nombre: string;
  permisos: readonly PermisoAyudante[];
}

const peticion = new AsyncLocalStorage<{ ayuda: AyudaEnCurso | null }>();

/** Abre el contexto de cada petición (`configurarApp`). Dentro de `await` y `Promise` se conserva. */
export function abrirContexto(
  _req: Request,
  _res: Response,
  next: NextFunction,
): void {
  peticion.run({ ayuda: null }, next);
}

/** Lo llama solo el guardia, después de comprobar el acceso. */
export function empezarAAyudar(ayuda: AyudaEnCurso): void {
  const actual = peticion.getStore();
  if (!actual) throw new Error('No hay una petición en curso.');
  actual.ayuda = ayuda;
}

/** Nulo si la petición la hace el dueño, el inquilino o el sistema. */
export const ayudaEnCurso = (): AyudaEnCurso | null =>
  peticion.getStore()?.ayuda ?? null;
