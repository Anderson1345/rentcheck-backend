import { NotFoundException } from '@nestjs/common';
import {
  EstadoContrato,
  EstadoSolicitudMantenimiento,
  Prisma,
  RolSolicitante,
  TipoPlantillaContrato,
} from '@prisma/client';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { COBRO_QUE_MUESTRA_EL_COSTO } from './vista-cobro';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const dia = (fecha: Date | null) => fecha?.toISOString().slice(0, 10) ?? null;

/** Normas de vivienda sobre reparaciones. Se devuelven sin decir quién debe pagar (R13). */
export const BASE_LEGAL_ARREGLOS = [
  'ley820-art8-obligaciones-arrendador',
  'ley820-art9-obligaciones-arrendatario',
  'ley820-art27-descuento-reparaciones',
];

export const baseLegalDeArreglo = (plantilla?: TipoPlantillaContrato | null) =>
  plantilla === TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
    ? BASE_LEGAL_ARREGLOS
    : [];

export interface DatosDelArreglo {
  adjunto_ruta: string | null;
  estado: EstadoSolicitudMantenimiento;
  creado_en: Date;
  resuelta_en: Date | null;
  pedida_el: Date | null;
  visita_en: Date | null;
  costo_centavos: number | null;
  lo_arreglo_nombre: string | null;
  lo_arreglo_telefono: string | null;
}

/** null si no está resuelto, si no se sabe cuándo quedó o si se anotó después sin decir cuándo se pidió. */
export function diasQueTomo(
  a: Pick<DatosDelArreglo, 'creado_en' | 'resuelta_en' | 'pedida_el'>,
): number | null {
  if (!a.resuelta_en) return null;
  const desde = a.pedida_el ?? hoyEnBogota(a.creado_en);
  const dias =
    (hoyEnBogota(a.resuelta_en).getTime() - desde.getTime()) / MS_POR_DIA;
  return dias < 0 ? null : dias;
}

/** Lo que ven los dos. El costo y quién lo arregló salen de aquí por separado: solo son de quien arrienda. */
export function separarLoDeQuienArrienda<T extends DatosDelArreglo>(fila: T) {
  const {
    costo_centavos,
    lo_arreglo_nombre,
    lo_arreglo_telefono,
    adjunto_ruta,
    ...resto
  } = fila;
  return {
    adjunto_ruta,
    comun: {
      ...resto,
      pedida_el: dia(fila.pedida_el),
      visita_en: dia(fila.visita_en),
      dias_que_tomo: diasQueTomo(fila),
    },
    deQuienArrienda: { costo_centavos, lo_arreglo_nombre, lo_arreglo_telefono },
  };
}

/** Las facturas de quien arrienda no las ve quien vive ahí, salvo que le hayan propuesto pagar una parte. */
export const seguimientosQueVe = (
  rol: RolSolicitante,
): Prisma.SeguimientoArregloWhereInput =>
  rol === RolSolicitante.ARRENDADOR
    ? {}
    : {
        OR: [
          { NOT: { tipo: 'FACTURA', autor: RolSolicitante.ARRENDADOR } },
          { solicitud: { cobros: { some: COBRO_QUE_MUESTRA_EL_COSTO } } },
        ],
      };

export interface QuienMira {
  rol: RolSolicitante;
  id: string;
}

/** 404 si el arreglo no existe o no es de quien pregunta. */
export async function exigirArregloDe(
  db: Pick<Prisma.TransactionClient, 'solicitudMantenimiento'>,
  id: string,
  { rol, id: duenoId }: QuienMira,
): Promise<void> {
  const arreglo = await db.solicitudMantenimiento.findFirst({
    where: {
      id,
      ...(rol === RolSolicitante.ARRENDADOR
        ? { arrendador_id: duenoId }
        : arreglosDelInquilino(duenoId)),
    },
    select: { id: true },
  });
  if (!arreglo) {
    throw new NotFoundException('Arreglo no encontrado.');
  }
}

/** Los arreglos que ve un inquilino: suyos y de unidades con un contrato suyo ya vinculado. */
export const arreglosDelInquilino = (
  inquilinoId: string,
): Prisma.SolicitudMantenimientoWhereInput => ({
  inquilino_id: inquilinoId,
  unidad: {
    contratos: {
      some: { inquilino_id: inquilinoId, vinculado_en: { not: null } },
    },
  },
});

/**
 * El contrato de un arreglo. Los de ahora lo guardan; los de antes de BK2 no: es el del hecho con que se pidió o, si
 * es anterior a los hechos, el vigente cuando se creó y, si no hay, el más reciente de esa persona ahí.
 */
export async function contratoDeSolicitud(
  db: Pick<Prisma.TransactionClient, 'hecho' | 'contrato'>,
  solicitud: {
    id: string;
    contrato_id: string | null;
    unidad_id: string;
    inquilino_id: string;
    creado_en: Date;
  },
): Promise<string | null> {
  if (solicitud.contrato_id) return solicitud.contrato_id;
  const pedido = await db.hecho.findFirst({
    where: { solicitud_id: solicitud.id, tipo: 'ARREGLO_PEDIDO' },
    select: { contrato_id: true },
  });
  if (pedido) return pedido.contrato_id;
  const contratos = await db.contrato.findMany({
    where: {
      unidad_id: solicitud.unidad_id,
      inquilino_id: solicitud.inquilino_id,
      estado: { not: EstadoContrato.CANCELADO },
    },
    orderBy: { fecha_inicio: 'desc' },
    select: { id: true, fecha_inicio: true },
  });
  return (
    contratos.find((c) => c.fecha_inicio <= solicitud.creado_en)?.id ??
    contratos[0]?.id ??
    null
  );
}
