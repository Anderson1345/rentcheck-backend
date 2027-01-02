import { type Prisma, TipoPlantillaContrato, TipoUnidad } from '@prisma/client';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { plantillaEsperadaParaUnidad } from '../contrato/plantilla-unidad';
import { primerNombre } from '../enlace/enlace-html';
import { datosDeFicha, noAplica } from '../inmueble/ficha/ficha.util';
import type { AnuncioPublicoDto } from './dto/anuncio-publico.dto';
import { espacioDeFoto } from './espacio-de-foto';
import { datosEnTexto, lugarPublico } from './texto-con-datos';
import { totalAlMes } from './total-al-mes';
import {
  fotosQueSalen,
  libreDesde,
  type Lugar,
  SELECT_LUGAR,
} from './visibilidad';

/** Lo que hay que leer para armar el cuerpo público y para saber si se ve. */
export const SELECT_ANUNCIO_PUBLICO = {
  codigo: true,
  titulo: true,
  descripcion: true,
  estado: true,
  confirmado_en: true,
  oculto_en: true,
  creado_en: true,
  arrendador: { select: { nombre: true } },
  unidad: {
    select: {
      ...SELECT_LUGAR,
      fotos_ficha: {
        ...SELECT_LUGAR.fotos_ficha,
        // Lo escribió una persona: solo se lee para `espacioDeFoto`.
        select: { ...SELECT_LUGAR.fotos_ficha.select, espacio: true },
      },
    },
  },
} as const satisfies Prisma.AnuncioSelect;
export type FilaAnuncioPublico = Prisma.AnuncioGetPayload<{
  select: typeof SELECT_ANUNCIO_PUBLICO;
}>;
/** Lo que lleva el cuerpo público: la vista previa lo arma también sin anuncio. */
export type DatosDelAnuncio = Pick<
  FilaAnuncioPublico,
  'codigo' | 'titulo' | 'descripcion' | 'arrendador' | 'unidad'
> & { creado_en: Date | null };

export const esVivienda = (
  unidad: Pick<Lugar, 'tipo' | 'uso_permitido'>,
): boolean =>
  plantillaEsperadaParaUnidad(unidad.tipo, unidad.uso_permitido) ===
  TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820;

const NOMBRE_DEL_TIPO: Record<TipoUnidad, string> = {
  APARTAMENTO: 'Apartamento',
  CASA: 'Casa',
  LOCAL: 'Local',
  PARQUEADERO: 'Parqueadero',
  HABITACION: 'Habitación',
};

/** «Apartamento de 2 habitaciones», si nadie escribió otro. */
export function tituloArmado(
  tipo: TipoUnidad,
  habitaciones: number | null,
): string {
  const nombre = NOMBRE_DEL_TIPO[tipo];
  if (
    (tipo !== TipoUnidad.APARTAMENTO && tipo !== TipoUnidad.CASA) ||
    !habitaciones
  ) {
    return nombre;
  }
  return `${nombre} de ${habitaciones} ${habitaciones === 1 ? 'habitación' : 'habitaciones'}`;
}

/** De quien arrienda, solo el primer nombre, y solo si lo que escribió es un nombre (R16). */
function quienArrienda(nombre: string): string {
  const primero = primerNombre(nombre);
  return primero && datosEnTexto(primero).length === 0
    ? primero
    : 'Quien arrienda';
}

export interface OpcionesDelCuerpo {
  ahora: Date;
  /** Las listas llevan solo la primera. */
  maximoDeFotos?: number;
  /** Solo la vista previa: también las que se van a limpiar al publicar. */
  conUbicacion?: boolean;
  /** Las unidades que tienen algo que contar (`unidadesConHistoria`). Solo falta donde ese dato no se muestra. */
  conHistoria?: ReadonlySet<string>;
}

const fotosDelCuerpo = (
  { unidad }: Pick<DatosDelAnuncio, 'unidad'>,
  { maximoDeFotos, conUbicacion }: Omit<OpcionesDelCuerpo, 'ahora'>,
) => fotosQueSalen(unidad, { conUbicacion }).slice(0, maximoDeFotos);

/** Los archivos que hay que firmar para `armarAnuncioPublico` con las mismas opciones. */
export const rutasDelAnuncio = (
  fila: Pick<DatosDelAnuncio, 'unidad'>,
  opciones: Omit<OpcionesDelCuerpo, 'ahora'> = {},
): string[] => [
  ...new Set(
    fotosDelCuerpo(fila, opciones).flatMap(({ ruta, miniatura_ruta }) =>
      miniatura_ruta ? [ruta, miniatura_ruta] : [ruta],
    ),
  ),
];

/**
 * El cuerpo que ve quien busca (R15 y R16): sale de la ficha en cada lectura y no tiene de dónde sacar nada privado, porque
 * `SELECT_ANUNCIO_PUBLICO` no lo lee. Del espacio de una foto sale solo cuál de la lista es, nunca lo escrito. No firma archivos: recibe cómo convertir una ruta en dirección, para que una lista
 * los firme todos de una vez. Pura.
 */
export function armarAnuncioPublico(
  fila: DatosDelAnuncio,
  urlDe: (ruta: string) => string | null,
  opciones: OpcionesDelCuerpo,
): AnuncioPublicoDto {
  const { unidad } = fila;
  const ficha = datosDeFicha(unidad);
  // Un dato que quedó de cuando el lugar era otra cosa no se muestra.
  for (const campo of noAplica(unidad.tipo, unidad.uso_permitido)) {
    // El piso de una casa no se pide, pero si está se puede decir.
    if (campo !== 'piso') Object.assign(ficha, { [campo]: null });
  }
  return {
    codigo: fila.codigo,
    titulo: fila.titulo ?? tituloArmado(unidad.tipo, ficha.numero_habitaciones),
    descripcion: fila.descripcion,
    tipo: unidad.tipo,
    ciudad: lugarPublico(unidad.inmueble.ciudad) ?? 'Colombia',
    localidad: lugarPublico(unidad.inmueble.localidad),
    barrio: lugarPublico(unidad.inmueble.barrio),
    fotos: fotosDelCuerpo(fila, opciones).map(
      ({ ruta, miniatura_ruta, espacio }) => ({
        url: urlDe(ruta),
        miniatura_url: urlDe(miniatura_ruta ?? ruta),
        espacio: espacioDeFoto(espacio),
      }),
    ),
    metros_cuadrados: ficha.metros_cuadrados,
    numero_habitaciones: ficha.numero_habitaciones,
    numero_banos: ficha.numero_banos,
    piso: ficha.piso,
    ascensor: ficha.ascensor,
    acepta_mascotas: ficha.acepta_mascotas,
    amoblado: ficha.amoblado,
    parqueadero: ficha.parqueadero,
    administracion: ficha.administracion,
    servicios_incluidos: ficha.servicios_incluidos,
    respaldo_pedido: ficha.respaldo_pedido,
    libre_desde: libreDesde(unidad, hoyEnBogota(opciones.ahora)).libre_desde,
    al_mes: totalAlMes(unidad),
    ...(esVivienda(unidad) ? { sin_deposito: true as const } : {}),
    arrienda: quienArrienda(fila.arrendador.nombre),
    con_historia: opciones.conHistoria?.has(unidad.id) ?? false,
    publicado_en: fila.creado_en,
  };
}
