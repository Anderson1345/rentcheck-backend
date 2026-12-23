import { normalizar } from './conversacion';

export interface UnidadBuscable {
  id: string;
  nombre: string;
  tipo: string;
  direccion: string;
}

const VACIAS = new Set(
  'el la los las lo un una mi mis de del en al con que es para unidad numero no nro'.split(
    ' ',
  ),
);
const SINONIMOS = new Map(
  Object.entries({
    apartamento: 'apto',
    apt: 'apto',
    ap: 'apto',
    apartaestudio: 'apto',
    cuarto: 'habitacion',
    pieza: 'habitacion',
    garaje: 'parqueadero',
    cl: 'calle',
    cll: 'calle',
    cra: 'carrera',
    kra: 'carrera',
    cr: 'carrera',
    kr: 'carrera',
    av: 'avenida',
  }),
);

/** Las palabras que identifican: "el Apto302" → apto, 302. */
export function claves(texto: string): string[] {
  const partes: string[] = normalizar(texto).match(/\d+|\p{L}+/gu) ?? [];
  return partes.map((p) => SINONIMOS.get(p) ?? p).filter((p) => !VACIAS.has(p));
}

/**
 * Las unidades que casan con lo que dijo la persona, por nombre y dirección. Se queda con el nivel más preciso que
 * tenga alguna: el nombre completo, parte del nombre, o nombre y dirección juntos. Nunca busca por id.
 */
export function buscarUnidades<T extends UnidadBuscable>(
  pedido: string,
  unidades: readonly T[],
): T[] {
  const buscadas = claves(pedido);
  if (buscadas.length === 0) return [];
  const candidatas = unidades.map((unidad) => {
    const tipo = claves(unidad.tipo);
    const nombre = new Set(claves(unidad.nombre));
    return {
      unidad,
      tipo: new Set(tipo),
      nombre,
      conTipo: new Set([...nombre, ...tipo]),
      todo: new Set([...nombre, ...tipo, ...claves(unidad.direccion)]),
    };
  });
  type Candidata = (typeof candidatas)[number];
  const estan = (en: (c: Candidata) => Set<string>) => (c: Candidata) =>
    buscadas.every((p) => en(c).has(p));
  const niveles: ((c: Candidata) => boolean)[] = [
    (c) =>
      estan((x) => x.conTipo)(c) &&
      [...c.nombre].every((p) => buscadas.includes(p) || c.tipo.has(p)) &&
      buscadas.some((p) => !c.tipo.has(p)),
    estan((c) => c.conTipo),
    estan((c) => c.todo),
  ];
  for (const nivel of niveles) {
    const hallada = candidatas.filter(nivel);
    if (hallada.length) return hallada.map((c) => c.unidad);
  }
  return [];
}
