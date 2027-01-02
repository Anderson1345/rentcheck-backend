/** Lo único que se dice en público de qué muestra una foto (BK4 J1). */
export const ESPACIOS_DE_FOTO = [
  'SALA',
  'COMEDOR',
  'COCINA',
  'HABITACION',
  'BANO',
  'TERRAZA',
  'FACHADA',
  'OTRO',
] as const;
export type EspacioDeFoto = (typeof ESPACIOS_DE_FOTO)[number];

const PALABRAS: Record<Exclude<EspacioDeFoto, 'OTRO'>, string> = {
  SALA: 'sala salas salita',
  COMEDOR: 'comedor comedores',
  COCINA: 'cocina cocinas cocineta',
  HABITACION:
    'habitacion habitaciones alcoba alcobas cuarto cuartos dormitorio dormitorios recamara recamaras pieza piezas',
  BANO: 'bano banos',
  TERRAZA: 'terraza terrazas',
  FACHADA: 'fachada fachadas',
};
const POR_PALABRA = new Map(
  Object.entries(PALABRAS).flatMap(([espacio, palabras]) =>
    palabras
      .split(' ')
      .map((palabra) => [palabra, espacio as EspacioDeFoto] as const),
  ),
);
/** Van antes del espacio sin decir cuál es: «la segunda habitación», «foto de la cocina». */
const SOBRAN = new Set(
  'foto fotos de del el la los las un una otro otra otros otras gran primer primera segundo segunda tercer tercera'.split(
    ' ',
  ),
);
const OTRO = /^otr[oa]s?$/;
/** «Cuarto de ropas» no es para dormir, y «cuarto de baño» es un baño. «Cuarto piso» es dónde queda. */
const CUARTO_PARA_DORMIR =
  /^cuartos?( (principal|auxiliar|sencillo|doble|grande|pequeno|de (huespedes|servicio|visitas|los ninos|ninos)))*$/;

/**
 * El espacio que alguien escribió a mano, si es uno de la lista. Manda de qué se habla primero: «Baño de la habitación» es
 * un baño y «Vista desde la terraza» no es una terraza. Lo que no se reconoce es null, nunca el texto (R16). Pura.
 */
export function espacioDeFoto(texto: string): EspacioDeFoto | null {
  const palabras =
    texto
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  if (palabras.length === 1 && OTRO.test(palabras[0])) return 'OTRO';
  const desde = palabras.findIndex((palabra) => !SOBRAN.has(palabra));
  const primera = palabras[desde];
  if (primera === undefined) return null;
  if (/^cuartos?$/.test(primera)) {
    const resto = palabras.slice(desde);
    if (resto[1] === 'de' && resto[2] === 'bano') return 'BANO';
    return CUARTO_PARA_DORMIR.test(resto.join(' ')) ? 'HABITACION' : null;
  }
  return POR_PALABRA.get(primera) ?? null;
}
