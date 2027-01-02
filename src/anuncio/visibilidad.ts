import { EstadoAnuncio, EstadoContrato, Prisma } from '@prisma/client';
import { sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { fechaFinParaEstadoCuenta } from '../common/terminacion.util';
import { finEfectivoContrato } from '../common/traslape.util';
import {
  datosDeFicha,
  type FaltaDeFicha,
  faltanDeFicha,
  prefijoFotoFicha,
  SELECT_DATOS_FICHA,
} from '../inmueble/ficha/ficha.util';
import {
  DIAS_VISIBLE_SIN_CONFIRMAR,
  type RazonFotoNoSale,
  type RazonNoSeVe,
  type SituacionAnuncio,
} from './tipos';

// Todo se calcula al leer (BK3 H2). La búsqueda repite estas reglas en SQL: por eso cada una es corta y está escrita aquí
// y en ningún otro lugar.

const SELECT_CONTRATO = {
  estado: true,
  fecha_inicio: true,
  fecha_fin: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  aviso_no_renovacion: { select: { cancelado_en: true } },
} as const satisfies Prisma.ContratoSelect;
export type ContratoDelLugar = Prisma.ContratoGetPayload<{
  select: typeof SELECT_CONTRATO;
}>;
/** Los contratos de una unidad, para saber si está libre y cuándo vivió alguien ahí. */
export const CONTRATOS_DEL_LUGAR = {
  where: { estado: { not: EstadoContrato.CANCELADO } },
  select: SELECT_CONTRATO,
} as const satisfies Prisma.Unidad$contratosArgs;

const SELECT_FOTO = {
  id: true,
  ruta: true,
  miniatura_ruta: true,
  visible: true,
  tomada_en: true,
  sin_ubicacion_en: true,
  mostrar_habitada_en: true,
} as const satisfies Prisma.FotoUnidadSelect;
export type FotoDelLugar = Pick<
  Prisma.FotoUnidadGetPayload<{ select: typeof SELECT_FOTO }>,
  'visible' | 'tomada_en' | 'sin_ubicacion_en' | 'mostrar_habitada_en'
>;

/** Lo que hay que leer de la unidad. No trae nada privado (R16): ni el nombre, ni la dirección, ni la matrícula. */
export const SELECT_LUGAR = {
  id: true,
  inmueble_id: true,
  tipo: true,
  uso_permitido: true,
  canon_base_centavos: true,
  ...SELECT_DATOS_FICHA,
  inmueble: { select: { ciudad: true, localidad: true, barrio: true } },
  contratos: CONTRATOS_DEL_LUGAR,
  fotos_ficha: {
    where: { retirada_en: null },
    orderBy: [{ orden: 'asc' }, { creado_en: 'asc' }],
    select: SELECT_FOTO,
  },
} as const satisfies Prisma.UnidadSelect;
export type Lugar = Prisma.UnidadGetPayload<{ select: typeof SELECT_LUGAR }>;

export interface EstadoGuardado {
  estado: EstadoAnuncio;
  confirmado_en: Date;
  oculto_en: Date | null;
}

const VIGENCIA_MS = DIAS_VISIBLE_SIN_CONFIRMAR * 24 * 60 * 60 * 1000;

/** El instante en que deja de verse si nadie confirma. */
export const venceEn = (confirmadoEn: Date): Date =>
  new Date(confirmadoEn.getTime() + VIGENCIA_MS);

export function situacionDe(
  anuncio: EstadoGuardado,
  ahora: Date,
): SituacionAnuncio {
  if (anuncio.estado === EstadoAnuncio.CERRADO) return 'CERRADO';
  if (anuncio.oculto_en !== null) return 'EN_REVISION';
  if (anuncio.estado === EstadoAnuncio.PAUSADO) return 'PAUSADO';
  return venceEn(anuncio.confirmado_en).getTime() <= ahora.getTime()
    ? 'POR_CONFIRMAR'
    : 'VISIBLE';
}

/** Un contrato activo que ya se sabe que termina: terminación confirmada o aviso de no renovación vigente. */
const conSalidaSegura = (contrato: ContratoDelLugar) =>
  contrato.estado === EstadoContrato.ACTIVO &&
  (contrato.terminacionAnticipadaConfirmadaEn !== null ||
    contrato.aviso_no_renovacion?.cancelado_en === null);

/**
 * Si la unidad está ocupada y, si no, desde qué día se puede vivir ahí (null: ya). Ocupa un contrato activo sin salida
 * segura, o uno programado.
 */
export function libreDesde(
  lugar: Pick<Lugar, 'disponible_desde'> & {
    contratos: readonly ContratoDelLugar[];
  },
  hoy: Date,
): { ocupada: boolean; libre_desde: string | null } {
  const vigentes = lugar.contratos.filter(
    ({ estado }) =>
      estado === EstadoContrato.ACTIVO || estado === EstadoContrato.PROGRAMADO,
  );
  if (!vigentes.every(conSalidaSegura)) {
    return { ocupada: true, libre_desde: null };
  }
  const dias = vigentes.map((contrato) =>
    sumarDiasUTC(
      finEfectivoContrato({
        inicio: contrato.fecha_inicio,
        fin: contrato.fecha_fin,
        terminacion_fecha_efectiva: contrato.terminacion_fecha_efectiva,
        confirmada: contrato.terminacionAnticipadaConfirmadaEn !== null,
      }),
      1,
    ).getTime(),
  );
  const desde = Math.max(lugar.disponible_desde?.getTime() ?? 0, ...dias);
  return {
    ocupada: false,
    libre_desde:
      desde > hoy.getTime() ? new Date(desde).toISOString().slice(0, 10) : null,
  };
}

/** Se tomó entre el primer y el último día de un contrato: muestra las cosas de quien vivía ahí. */
export function conAlguienViviendo(
  tomadaEn: Date,
  contratos: readonly ContratoDelLugar[],
): boolean {
  const dia = hoyEnBogota(tomadaEn).getTime();
  return contratos.some(
    (contrato) =>
      contrato.estado !== EstadoContrato.PROGRAMADO &&
      contrato.estado !== EstadoContrato.CANCELADO &&
      contrato.fecha_inicio.getTime() <= dia &&
      // Uno activo no ha terminado, diga lo que diga su fecha.
      (contrato.estado === EstadoContrato.ACTIVO ||
        dia <= fechaFinParaEstadoCuenta(contrato).getTime()),
  );
}

/** Por qué una foto de la ficha no puede salir; null si sale. */
export function razonDeFoto(
  foto: FotoDelLugar,
  contratos: readonly ContratoDelLugar[],
): RazonFotoNoSale | null {
  if (!foto.visible) return 'ESCONDIDA';
  if (
    foto.mostrar_habitada_en === null &&
    conAlguienViviendo(foto.tomada_en, contratos)
  ) {
    return 'CON_ALGUIEN_VIVIENDO';
  }
  return foto.sin_ubicacion_en === null ? 'CON_UBICACION' : null;
}

/**
 * En orden. La primera es la que va en las listas y en la página. `conUbicacion` agrega las que todavía la traen: solo
 * para la vista previa, que nadie más ve, porque se limpian al publicar.
 */
export function fotosQueSalen<F extends Lugar['fotos_ficha'][number]>(
  lugar: Pick<Lugar, 'id' | 'inmueble_id' | 'contratos'> & {
    fotos_ficha: F[];
  },
  { conUbicacion = false } = {},
): F[] {
  // Solo lo que guardó la ficha en su carpeta: nunca un inventario, un daño, una factura ni un soporte.
  const prefijo = prefijoFotoFicha(lugar.inmueble_id, lugar.id);
  return lugar.fotos_ficha.filter((foto) => {
    const razon = razonDeFoto(foto, lugar.contratos);
    return (
      foto.ruta.startsWith(prefijo) &&
      (razon === null || (conUbicacion && razon === 'CON_UBICACION'))
    );
  });
}

/** Lo que falta por responder de la ficha, sin mirar las fotos, y el arriendo en cero. */
export function faltanDelLugar(
  lugar: Lugar,
): (FaltaDeFicha | 'canon_base_centavos')[] {
  const faltan = faltanDeFicha(datosDeFicha(lugar), lugar, 1);
  return lugar.canon_base_centavos > 0
    ? faltan
    : ['canon_base_centavos', ...faltan];
}

/** Lo que cambió en el lugar y no deja ver el anuncio, aunque esté publicado. */
export function razonesNoSeVe(lugar: Lugar, ahora: Date): RazonNoSeVe[] {
  const razones: RazonNoSeVe[] = [];
  if (faltanDelLugar(lugar).length > 0) razones.push('FICHA_INCOMPLETA');
  if (fotosQueSalen(lugar).length === 0) razones.push('SIN_FOTOS_PARA_MOSTRAR');
  if (libreDesde(lugar, hoyEnBogota(ahora)).ocupada) {
    razones.push('UNIDAD_OCUPADA');
  }
  return razones;
}

/** ÚNICA respuesta a «¿se ve?»: publicado, confirmado, sin reportes por revisar y con el lugar en orden. */
export function visibilidadDe(
  anuncio: EstadoGuardado & { unidad: Lugar },
  ahora: Date,
): {
  situacion: SituacionAnuncio;
  se_ve: boolean;
  no_se_ve_por: RazonNoSeVe[];
} {
  const situacion = situacionDe(anuncio, ahora);
  const no_se_ve_por =
    situacion === 'CERRADO' ? [] : razonesNoSeVe(anuncio.unidad, ahora);
  return {
    situacion,
    se_ve: situacion === 'VISIBLE' && no_se_ve_por.length === 0,
    no_se_ve_por,
  };
}
