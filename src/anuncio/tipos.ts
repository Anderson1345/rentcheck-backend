import type {
  AdministracionUnidad,
  Parqueadero,
  RespaldoPedido,
  TipoUnidad,
} from '@prisma/client';

// Lo que comparten las partes del portal (BK3 H0). Cada una programa contra estos tipos.

/** A los cuántos días de `confirmado_en` un anuncio deja de verse si nadie dice que sigue libre. */
export const DIAS_VISIBLE_SIN_CONFIRMAR = 15;

/** Se calcula al leer; nunca se guarda. */
export const SITUACIONES_ANUNCIO = [
  'VISIBLE',
  'PAUSADO',
  'POR_CONFIRMAR',
  'EN_REVISION',
  'CERRADO',
] as const;
export type SituacionAnuncio = (typeof SITUACIONES_ANUNCIO)[number];

/** Un anuncio publicado puede no verse por algo que cambió en el lugar. */
export const RAZONES_NO_SE_VE = [
  'FICHA_INCOMPLETA',
  'SIN_FOTOS_PARA_MOSTRAR',
  'UNIDAD_OCUPADA',
] as const;
export type RazonNoSeVe = (typeof RAZONES_NO_SE_VE)[number];

/**
 * Lo que puede faltar para publicar, además de lo que ya dice la ficha (`FaltaDeFicha`):
 * - `canon_base_centavos`: el arriendo está en cero.
 * - `foto_para_mostrar`: hay fotos, pero ninguna puede salir (`fotos_que_no_salen` dice por qué).
 * - `matricula_arrendador`: la pide la Ley 820, art. 28, desde el sexto contrato de vivienda.
 */
export const FALTAS_DEL_ANUNCIO = [
  'canon_base_centavos',
  'foto_para_mostrar',
  'matricula_arrendador',
] as const;

/** Por qué una foto de la ficha no sale en el anuncio. */
export const RAZONES_FOTO_NO_SALE = [
  /** Quien arrienda la escondió. */
  'ESCONDIDA',
  /** Se tomó con alguien viviendo ahí y nadie ha dicho que se puede mostrar. */
  'CON_ALGUIEN_VIVIENDO',
  /** Todavía trae los datos de ubicación: se le quitan al publicar. Con el anuncio publicado, es que no se pudo. */
  'CON_UBICACION',
] as const;
export type RazonFotoNoSale = (typeof RAZONES_FOTO_NO_SALE)[number];

/** R17: de dónde sale un dato. */
export const ORIGENES_DATO = ['DECLARADO', 'ESTIMADO', 'REGISTRO'] as const;
export type OrigenDato = (typeof ORIGENES_DATO)[number];

export const CONCEPTOS_DEL_MES = [
  'ARRIENDO',
  'ADMINISTRACION',
  'SERVICIOS',
] as const;
export type ConceptoDelMes = (typeof CONCEPTOS_DEL_MES)[number];

/** Los datos de la ficha que se muestran en un anuncio. Nada más de la unidad ni del inmueble es público (R16). */
export interface DatosPublicosDelLugar {
  tipo: TipoUnidad;
  ciudad: string;
  localidad: string | null;
  barrio: string | null;
  metros_cuadrados: number | null;
  numero_habitaciones: number | null;
  numero_banos: number | null;
  piso: number | null;
  ascensor: boolean | null;
  acepta_mascotas: boolean | null;
  amoblado: boolean | null;
  parqueadero: Parqueadero | null;
  administracion: AdministracionUnidad | null;
  servicios_incluidos: boolean | null;
  respaldo_pedido: RespaldoPedido | null;
}

/**
 * Lo que se puede pedir al buscar. Los usan igual la búsqueda (H4), «Avísame» y «dilo con tus palabras» (H6). Sin el
 * campo, o en `null`, da igual. Ninguno es sobre personas (R18).
 */
export interface FiltrosPortal {
  tipo?: TipoUnidad | null;
  ciudad?: string | null;
  /** Barrios o localidades; basta con uno. */
  zonas?: string[];
  /** Al mes, con todo. */
  maximo_centavos?: number | null;
  mascotas?: boolean | null;
  amoblado?: boolean | null;
  parqueadero?: boolean | null;
  sin_codeudor?: boolean | null;
  ascensor?: boolean | null;
  con_historia?: boolean | null;
  habitaciones_minimas?: number | null;
}
