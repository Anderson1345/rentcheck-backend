import type { RolSolicitante } from '@prisma/client';
import { readFileSync } from 'fs';
import { join } from 'path';

// La base como la describe schema.prisma: para comprobar que lo que se promete de cada tabla vale para todas. Se lee el
// archivo porque `Prisma.dmmf`, al correr, no dice de qué lado está la columna de una relación.

export interface Campo {
  name: string;
  type: string;
  /** Tiene la columna de la relación: la fila es de lo que nombra. */
  apunta: boolean;
}
export interface Modelo {
  name: string;
  fields: readonly Campo[];
}

export const MODELOS: readonly Modelo[] = [
  ...readFileSync(
    join(__dirname, '..', 'prisma', 'schema.prisma'),
    'utf8',
  ).matchAll(/^model (\w+) \{([^}]*)^\}/gm),
].map(([, name, cuerpo]) => ({
  name,
  fields: [...cuerpo.matchAll(/^ +(\w+) +(\w+)(.*)$/gm)].map(
    ([, campo, type, resto]) => ({
      name: campo,
      type,
      apunta: /@relation\([^)]*fields:/.test(resto),
    }),
  ),
}));

const CUENTA = { ARRENDADOR: 'Arrendador', INQUILINO: 'Inquilino' } as const;
/** Columnas que nombran a una persona aunque la tabla no tenga una relación. */
const NOMBRA_A_ALGUIEN =
  /^(?:(?:arrendador|inquilino|usuario|actor)_id|tomada_por|correo|cedula|telefono)$/;

/** Las relaciones que guarda esta tabla: las del otro lado no llevan columna aquí. */
const relaciones = ({ fields }: Modelo) =>
  fields.filter(({ apunta }) => apunta);

/** El camino más corto de una tabla a la cuenta de ese rol, por el nombre de cada relación; null si no llega. */
export function caminoA(
  modelos: readonly Modelo[],
  desde: string,
  rol: RolSolicitante,
): string[] | null {
  const porNombre = new Map(modelos.map((modelo) => [modelo.name, modelo]));
  const vistos = new Set([desde]);
  let frontera: { modelo: string; camino: string[] }[] = [
    { modelo: desde, camino: [] },
  ];
  while (frontera.length > 0) {
    const llego = frontera.find(({ modelo }) => modelo === CUENTA[rol]);
    if (llego) return llego.camino;
    frontera = frontera.flatMap(({ modelo, camino }) =>
      relaciones(porNombre.get(modelo)!).flatMap(({ name, type }) => {
        if (vistos.has(type)) return [];
        vistos.add(type);
        return [{ modelo: type, camino: [...camino, name] }];
      }),
    );
  }
  return null;
}

/** Las tablas con algo de una persona: llegan a una cuenta por sus relaciones o guardan uno de sus datos. */
export const tablasConPersonas = (modelos: readonly Modelo[]): string[] =>
  modelos
    .filter(
      ({ name, fields }) =>
        caminoA(modelos, name, 'ARRENDADOR') !== null ||
        caminoA(modelos, name, 'INQUILINO') !== null ||
        fields.some((campo) => NOMBRA_A_ALGUIEN.test(campo.name)),
    )
    .map(({ name }) => name);

/** El filtro de Prisma para las filas de esa persona en cualquier tabla. */
export function filasDe(
  tabla: string,
  rol: RolSolicitante,
  id: string,
): object | null {
  const camino = caminoA(MODELOS, tabla, rol);
  return (
    camino &&
    camino.reduceRight<object>((donde, relacion) => ({ [relacion]: donde }), {
      id,
    })
  );
}
