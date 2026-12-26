import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TOTAL_AL_MES_SQL } from './busqueda-sql';

export const ORDENES_BUSQUEDA = ['NUEVOS', 'PRECIO', 'TAMANO'] as const;
export type OrdenBusqueda = (typeof ORDENES_BUSQUEDA)[number];

interface Orden {
  /** Lo que ordena. */
  llave: Prisma.Sql;
  direccion: 'ASC' | 'DESC';
  /** Cómo se escribe la llave en un cursor. */
  forma: RegExp;
  tipo: Prisma.Sql;
}

/**
 * «Nuevos» va por `creado_en`, que nunca cambia: confirmar, activar o bajar el precio no mueve un anuncio mientras alguien
 * pasa de página. El precio sí puede cambiar en medio: se mueve ese anuncio y ningún otro.
 */
export const ORDENES: Record<OrdenBusqueda, Orden> = {
  NUEVOS: {
    llave: Prisma.sql`a.creado_en`,
    direccion: 'DESC',
    forma: /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/,
    tipo: Prisma.sql`timestamptz`,
  },
  PRECIO: {
    llave: TOTAL_AL_MES_SQL,
    direccion: 'ASC',
    forma: /^\d{1,15}$/,
    tipo: Prisma.sql`bigint`,
  },
  TAMANO: {
    llave: Prisma.sql`u.metros_cuadrados`,
    direccion: 'DESC',
    forma: /^\d{1,35}(\.\d{1,30})?$/,
    tipo: Prisma.sql`numeric`,
  },
};

/** El último anuncio de una página: su llave de orden y su id. */
export interface Posicion {
  llave: string;
  id: string;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Opaco: base64url de `ORDEN|llave|id`. */
export const codificarCursor = (
  orden: OrdenBusqueda,
  { llave, id }: Posicion,
): string =>
  Buffer.from(`${orden}|${llave}|${id}`, 'utf8').toString('base64url');

/** Un 31 de febrero tiene la forma, pero la base no lo recibe. */
function esInstante(texto: string): boolean {
  const fecha = new Date(texto);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString() === texto;
}

/** La posición de un cursor. Uno dañado o de otro orden es un 400. */
export function decodificarCursor(
  orden: OrdenBusqueda,
  cursor: string,
): Posicion {
  const [deOrden, llave, id, ...resto] = Buffer.from(cursor, 'base64url')
    .toString('utf8')
    .split('|');
  const sirve =
    deOrden === orden &&
    resto.length === 0 &&
    UUID.test(id) &&
    ORDENES[orden].forma.test(llave) &&
    (orden !== 'NUEVOS' || esInstante(llave));
  if (!sirve) {
    throw new BadRequestException({
      codigo: 'CURSOR_INVALIDO',
      mensaje: 'Esta lista ya cambió. Búscala otra vez desde el principio.',
    });
  }
  return { llave, id };
}
