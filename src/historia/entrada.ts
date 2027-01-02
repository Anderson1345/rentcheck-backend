import type { ActorHecho, MedioHecho, TipoHecho } from '@prisma/client';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import type { DatosDeHecho } from '../hecho/hecho.tipos';
import { GRUPO_DE_HECHO, type GrupoHistoria } from './grupos-historia';
import { textoDeHecho } from './textos-historia';

export const PAGOS_A_TIEMPO = 'PAGOS_A_TIEMPO';

export interface Entrada {
  id: string;
  tipo: TipoHecho | typeof PAGOS_A_TIEMPO;
  grupo: GrupoHistoria;
  /** `true`: sale de lo guardado antes de que existiera el registro. No se sabe quién ni a qué hora. */
  reconstruido: boolean;
  dia: Date;
  ocurrido_en: Date | null;
  actor: ActorHecho | null;
  medio: MedioHecho | null;
  texto: string;
  /** Si lo hizo alguien que le ayuda a quien arrienda, la frase que lo dice. */
  lo_hizo: string | null;
  pago_id: string | null;
  solicitud_id: string | null;
  antes: object | null;
  despues: object | null;
  /** Solo en PAGOS_A_TIEMPO. */
  agrupados: Agrupados | null;
  /** Solo para ordenar: nunca sale en la respuesta. */
  orden: number;
  secuencia: bigint;
}

export interface Agrupados {
  cantidad: number;
  desde: Date;
  hasta: Date;
  total_centavos: number;
}

/** De lo más nuevo a lo más viejo; a igual instante, lo último que se escribió. */
export function porFecha(a: Entrada, b: Entrada): number {
  if (a.orden !== b.orden) return b.orden - a.orden;
  if (a.secuencia !== b.secuencia) return a.secuencia > b.secuencia ? -1 : 1;
  return a.id < b.id ? 1 : -1;
}

/** Una entrada armada con lo que hay en las tablas. `cuando` ordena; de él solo se dice el día. */
export function reconstruida<T extends TipoHecho>(
  tipo: T,
  id: string,
  cuando: Date,
  datos: DatosDeHecho[T],
  vinculos: { pago_id?: string; solicitud_id?: string; esDia?: boolean } = {},
): Entrada {
  return {
    id: `${tipo}:${id}`,
    tipo,
    grupo: GRUPO_DE_HECHO[tipo],
    reconstruido: true,
    dia: vinculos.esDia ? cuando : hoyEnBogota(cuando),
    ocurrido_en: null,
    actor: null,
    medio: null,
    texto: textoDeHecho(tipo, datos.antes, datos.despues),
    lo_hizo: null,
    pago_id: vinculos.pago_id ?? null,
    solicitud_id: vinculos.solicitud_id ?? null,
    antes: datos.antes,
    despues: datos.despues,
    agrupados: null,
    orden: cuando.getTime(),
    secuencia: 0n,
  };
}
