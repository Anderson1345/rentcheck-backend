import { type InvitacionArriendo, Prisma } from '@prisma/client';
import { sumarMesesUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { textoDelMes } from '../servicio/al-dia.util';
import type {
  InvitacionArriendoDto,
  MesPropioDto,
  MiArriendoResumenDto,
  PagoPropioDto,
  RespuestaDesdeEnlace,
} from './dto/mi-arriendo.dto';

export const SELECT_INVITACION = {
  id: true,
  estado: true,
  con_fotos: true,
  con_danos: true,
  creado_en: true,
  vence_en: true,
  respondida_en: true,
  tomada_en: true,
  pagos_vistos: true,
  pagos_marcados: true,
} satisfies Prisma.InvitacionArriendoSelect;

export type InvitacionLeida = Prisma.InvitacionArriendoGetPayload<{
  select: typeof SELECT_INVITACION;
}>;

/** La última respuesta desde un enlace es la que vale para cada pago. */
export const SELECT_RESPUESTAS = {
  where: { respondida_en: { not: null } },
  orderBy: { respondida_en: 'asc' },
  select: { pagos_vistos: true, pagos_marcados: true },
} satisfies Prisma.ArriendoPropio$invitacionesArgs;

export type Respuestas = Pick<
  InvitacionArriendo,
  'pagos_vistos' | 'pagos_marcados'
>[];

export const ORDEN_DE_PAGOS = [
  { mes: 'desc' },
  { fecha: 'desc' },
  { creado_en: 'desc' },
  { id: 'asc' },
] satisfies Prisma.PagoPropioOrderByWithRelationInput[];

export const enDia = (fecha: Date) => fecha.toISOString().slice(0, 10);

export function desdeElEnlace(
  pagoId: string,
  respuestas: Respuestas,
): RespuestaDesdeEnlace | null {
  const ultima = respuestas.findLast((r) => r.pagos_vistos.includes(pagoId));
  if (!ultima) return null;
  return ultima.pagos_marcados.includes(pagoId) ? 'MARCADO' : 'SIN_MARCAR';
}

export type PagoPropioLeido = Prisma.PagoPropioGetPayload<object>;

export function vistaDePago(
  p: PagoPropioLeido,
  respuestas: Respuestas,
): PagoPropioDto {
  return {
    id: p.id,
    mes: textoDelMes(p.mes),
    valor_centavos: p.valor_centavos,
    fecha: enDia(p.fecha),
    medio: p.medio,
    nota: p.nota,
    con_foto: p.foto_ruta !== null,
    creado_en: p.creado_en,
    anulado_en: p.anulado_en,
    desde_el_enlace: desdeElEnlace(p.id, respuestas),
    pago_id: p.pago_id,
  };
}

export function vistaDeInvitacion(
  i: InvitacionLeida,
  ahora = new Date(),
): InvitacionArriendoDto {
  return {
    id: i.id,
    estado: i.estado,
    vencida: i.estado === 'ABIERTA' && i.vence_en <= ahora,
    con_fotos: i.con_fotos,
    con_danos: i.con_danos,
    creado_en: i.creado_en,
    vence_en: i.vence_en,
    respondida_en: i.respondida_en,
    tomada_en: i.tomada_en,
  };
}

type Arriendo = Prisma.ArriendoPropioGetPayload<object>;

export function resumenDe(
  a: Arriendo,
  invitacion: InvitacionLeida | null,
): MiArriendoResumenDto {
  return {
    id: a.id,
    lugar: a.lugar,
    nombre_arrendador: a.nombre_arrendador,
    valor_centavos: a.valor_centavos,
    dia_pago: a.dia_pago,
    desde: textoDelMes(a.desde),
    estado: a.estado,
    contrato_id: a.contrato_id,
    creado_en: a.creado_en,
    terminado_en: a.terminado_en,
    invitacion: invitacion && vistaDeInvitacion(invitacion),
  };
}

/**
 * Los meses, del más nuevo al más viejo. Uno sin pagos dice SIN_ANOTAR y nada más: que no esté anotado no dice que se
 * deba (BK2 G7).
 */
export function mesesDe(
  a: Pick<Arriendo, 'desde' | 'terminado_en'>,
  pagos: Pick<PagoPropioLeido, 'mes' | 'valor_centavos' | 'anulado_en'>[],
  hoy: Date = hoyEnBogota(),
): MesPropioDto[] {
  const vigentes = pagos.filter((p) => !p.anulado_en);
  const ultimo = Math.max(
    a.terminado_en ? hoyEnBogota(a.terminado_en).getTime() : hoy.getTime(),
    ...vigentes.map((p) => p.mes.getTime()),
  );
  const meses: MesPropioDto[] = [];
  for (
    let mes = a.desde;
    mes.getTime() <= ultimo;
    mes = sumarMesesUTC(mes, 1)
  ) {
    const delMes = vigentes.filter((p) => p.mes.getTime() === mes.getTime());
    meses.push({
      mes: textoDelMes(mes),
      estado: delMes.length > 0 ? 'ANOTADO' : 'SIN_ANOTAR',
      anotado_centavos: delMes.reduce((s, p) => s + p.valor_centavos, 0),
    });
  }
  return meses.reverse();
}
