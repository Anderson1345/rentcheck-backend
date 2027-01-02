import {
  EstadoContrato,
  EstadoSolicitudMantenimiento,
  Prisma,
  RolSolicitante,
  TipoDocumentoEmitido,
} from '@prisma/client';
import { mesesDeTermino } from '../../common/fechas-contrato.util';
import { hoyEnBogota } from '../../common/hoy-bogota.util';
import { fechaFinParaEstadoCuenta } from '../../common/terminacion.util';
import {
  contabanEn,
  SELECT_PAGOS_DE_PRUEBA,
} from '../../pagos-en-linea/de-prueba';
import { diasQueTomo } from '../../solicitud-mantenimiento/vista-arreglo';
import type {
  ArregloResueltoDto,
  ArriendoTerminadoDto,
  HistoriaDelLugarDto,
  QuienArriendaDto,
} from './dto';
import { temaDeArreglo } from './tema-arreglo';

const MAXIMO_EN_LISTA = 50;
/** Con menos, el promedio no dice nada, y puede señalar un arreglo. */
const MINIMO_PARA_PROMEDIO = 3;
const ORIGEN = 'REGISTRO';

// Lo que cuenta es lo mismo de `tieneHistoria`: arriendos terminados y arreglos resueltos. Aquí no se lee nada de quién
// vivió ahí, ni valores, ni cobros, ni cómo terminó: lo que no se lee no se puede escapar.

export const TERMINADOS = {
  estado: {
    in: [EstadoContrato.VENCIDO, EstadoContrato.TERMINADO_ANTICIPADAMENTE],
  },
} satisfies Prisma.ContratoWhereInput;
export const SELECT_ARRIENDO = {
  estado: true,
  fecha_inicio: true,
  fecha_fin: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  documentos_emitidos: {
    where: { tipo: TipoDocumentoEmitido.PAZ_Y_SALVO, anulado_en: null },
    select: { fecha_corte: true, emitido_en: true },
  },
  pagos: {
    where: SELECT_PAGOS_DE_PRUEBA.where,
    select: { resuelto_en: true, anulado_en: true },
  },
} as const satisfies Prisma.ContratoSelect;
type Arriendo = Prisma.ContratoGetPayload<{ select: typeof SELECT_ARRIENDO }>;

export const RESUELTOS = {
  estado: EstadoSolicitudMantenimiento.RESUELTO,
} satisfies Prisma.SolicitudMantenimientoWhereInput;
export const SELECT_FECHAS_DE_ARREGLO = {
  creado_en: true,
  resuelta_en: true,
  pedida_el: true,
  anotada_por: true,
} as const satisfies Prisma.SolicitudMantenimientoSelect;
/** El texto se lee solo para sacar el tema: no sale de `arreglo()`. */
export const SELECT_ARREGLO = {
  ...SELECT_FECHAS_DE_ARREGLO,
  titulo: true,
  descripcion: true,
} as const satisfies Prisma.SolicitudMantenimientoSelect;
type FechasDeArreglo = Prisma.SolicitudMantenimientoGetPayload<{
  select: typeof SELECT_FECHAS_DE_ARREGLO;
}>;
type Arreglo = Prisma.SolicitudMantenimientoGetPayload<{
  select: typeof SELECT_ARREGLO;
}>;

const mesDe = (dia: Date) => dia.toISOString().slice(0, 7);

/**
 * El paz y salvo se puede dar en cualquier mes del arriendo. «Terminó con paz y salvo» es solo si llega hasta el mes en que
 * terminó, o después. Uno que cuenta pagos de prueba no vale aquí: no demuestra que se pagó (BK4 J6).
 */
const terminoConPazYSalvo = (arriendo: Arriendo): boolean => {
  const ultimoMes = mesDe(fechaFinParaEstadoCuenta(arriendo));
  return arriendo.documentos_emitidos.some(
    ({ fecha_corte, emitido_en }) =>
      mesDe(fecha_corte ?? hoyEnBogota(emitido_en)) >= ultimoMes &&
      contabanEn(arriendo.pagos, emitido_en).length === 0,
  );
};

/** Lo que anotó quien arrienda trae las fechas que quiso escribir: no es un registro de cuánto se demoró. */
const diasRegistrados = (arreglo: FechasDeArreglo): number | null =>
  arreglo.anotada_por === RolSolicitante.INQUILINO
    ? diasQueTomo(arreglo)
    : null;

/** Lo último primero; lo que no tiene fecha, al final. */
const recientes = <T extends { mes: string | null }>(lista: T[]): T[] =>
  lista
    .sort((a, b) => (b.mes ?? '').localeCompare(a.mes ?? ''))
    .slice(0, MAXIMO_EN_LISTA);

const arriendo = (fila: Arriendo): ArriendoTerminadoDto => {
  const fin = fechaFinParaEstadoCuenta(fila);
  return {
    mes: mesDe(fin),
    meses: mesesDeTermino(fila.fecha_inicio, fin),
    con_paz_y_salvo: terminoConPazYSalvo(fila) || null,
    origen: ORIGEN,
  };
};

const arreglo = (fila: Arreglo): ArregloResueltoDto => ({
  mes: fila.resuelta_en && mesDe(hoyEnBogota(fila.resuelta_en)),
  dias: diasRegistrados(fila),
  tema: temaDeArreglo(fila.titulo, fila.descripcion),
  origen: ORIGEN,
});

function quienArrienda({
  correo_verificado_en,
  arriendos,
  arreglos,
}: {
  correo_verificado_en: Date | null;
  arriendos: Arriendo[];
  arreglos: FechasDeArreglo[];
}): QuienArriendaDto {
  const dias = arreglos
    .map(diasRegistrados)
    .filter((cuantos) => cuantos !== null);
  return {
    correo_comprobado: correo_verificado_en !== null,
    dias_promedio_en_resolver:
      dias.length >= MINIMO_PARA_PROMEDIO
        ? Math.round(dias.reduce((suma, uno) => suma + uno, 0) / dias.length)
        : null,
    arriendos_con_paz_y_salvo:
      arriendos.filter(terminoConPazYSalvo).length || null,
    origen: ORIGEN,
  };
}

/** La historia del lugar con lo leído de la base. Pura. */
export function armarHistoria(
  lugar: { arriendos: Arriendo[]; arreglos: Arreglo[] },
  deQuienArrienda: Parameters<typeof quienArrienda>[0],
): HistoriaDelLugarDto {
  return {
    sin_datos: lugar.arriendos.length === 0 && lugar.arreglos.length === 0,
    arriendos: recientes(lugar.arriendos.map(arriendo)),
    arreglos: recientes(lugar.arreglos.map(arreglo)),
    quien_arrienda: quienArrienda(deQuienArrienda),
  };
}
