import { Prisma } from '@prisma/client';

/** Las únicas 20, como las escribe la Alcaldía. */
export const LOCALIDADES_DE_BOGOTA = [
  'Antonio Nariño',
  'Barrios Unidos',
  'Bosa',
  'Chapinero',
  'Ciudad Bolívar',
  'Engativá',
  'Fontibón',
  'Kennedy',
  'La Candelaria',
  'Los Mártires',
  'Puente Aranda',
  'Rafael Uribe Uribe',
  'San Cristóbal',
  'Santa Fe',
  'Suba',
  'Sumapaz',
  'Teusaquillo',
  'Tunjuelito',
  'Usaquén',
  'Usme',
] as const;
export const BOGOTA = 'Bogotá';

// Dos escrituras del mismo lugar tienen la misma clave: sin tildes, sin mayúsculas y sin espacios de más. Cada regla está
// dos veces, en SQL para buscar y aquí para agrupar; una prueba las compara.

export const claveDeLugar = (texto: string): string =>
  texto
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** «Bogotá D.C.» y «Bogotá» son la misma ciudad. */
export const claveDeCiudad = (texto: string): string =>
  claveDeLugar(texto).replace(/^bogota[ ,]*d[. ]*c\.?$/, 'bogota');

/** El texto que llega siempre va como parámetro, y se compara con `=`: ahí `%` y `_` son letras. */
export const claveDeLugarSql = (texto: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`lower(btrim(regexp_replace(regexp_replace(normalize(${texto}, NFKD), '[\\u0300-\\u036f]', '', 'g'), '\\s+', ' ', 'g')))`;

export const claveDeCiudadSql = (texto: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`regexp_replace(${claveDeLugarSql(texto)}, '^bogota[ ,]*d[. ]*c[.]?$', 'bogota')`;
