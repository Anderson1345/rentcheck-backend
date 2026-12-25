import {
  EstadoActaEntrega,
  Momento,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import type { ResumenActaDto } from './dto/entrega.dto';

export const SELECT_RESUMEN = {
  id: true,
  momento: true,
  version: true,
  estado: true,
  juegos_de_llaves: true,
  lectura_agua: true,
  lectura_luz: true,
  lectura_gas: true,
  observacion: true,
  creada_en: true,
  enviada_en: true,
  respondida_en: true,
} satisfies Prisma.ActaEntregaSelect;

const SELECT_NOTA = {
  texto: true,
  foto_propia_id: true,
  creada_en: true,
} satisfies Prisma.NotaEntregaSelect;

const EN_ORDEN = [
  { creada_en: 'asc' },
  { orden: 'asc' },
] satisfies Prisma.NotaEntregaOrderByWithRelationInput[];

export const SELECT_FOTO = {
  id: true,
  zona: true,
  momento: true,
  subida_por: true,
  tomada_en: true,
  creado_en: true,
  foto_ruta: true,
  notas: { orderBy: EN_ORDEN, select: { ...SELECT_NOTA, acta_id: true } },
} satisfies Prisma.FotoInventarioSelect;

export type FotoLeida = Prisma.FotoInventarioGetPayload<{
  select: typeof SELECT_FOTO;
}>;

export const SELECT_ACTA = {
  ...SELECT_RESUMEN,
  contrato_id: true,
  huella: true,
  fotos: {
    orderBy: { orden: 'asc' },
    select: { foto: { select: SELECT_FOTO } },
  },
  fotos_inquilino: {
    orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
    select: SELECT_FOTO,
  },
  notas: {
    where: { foto_id: null },
    orderBy: EN_ORDEN,
    select: SELECT_NOTA,
  },
} satisfies Prisma.ActaEntregaSelect;

/** Las fotos que manda quien arrienda en una versión, en el orden del acta. */
export const fotosPorEnviar = (contrato_id: string, momento: Momento) =>
  ({
    where: { contrato_id, momento, subida_por: RolSolicitante.ARRENDADOR },
    orderBy: [{ zona: 'asc' }, { creado_en: 'asc' }, { id: 'asc' }],
  }) satisfies Prisma.FotoInventarioFindManyArgs;

export const SIN_COMENTARIOS = 'Sin comentarios';

export const fueRespondida = (estado: EstadoActaEntrega): boolean =>
  estado === EstadoActaEntrega.ACEPTADA ||
  estado === EstadoActaEntrega.ACEPTADA_CON_NOTAS;

/** Lo que se dice de una foto en ese acta. Sin respuesta todavía, nada. */
export function comentarioDe(
  estado: EstadoActaEntrega,
  notas: { texto: string }[],
): string | null {
  if (!fueRespondida(estado)) return null;
  return notas.map((n) => n.texto).join('\n') || SIN_COMENTARIOS;
}

/** De cada momento, la versión más alta que se envió. */
export function idsDeLasUltimas(
  actas: Pick<ResumenActaDto, 'id' | 'momento' | 'version' | 'estado'>[],
): Set<string> {
  const ultimas = new Map<Momento, { id: string; version: number }>();
  for (const acta of actas) {
    if (acta.estado === EstadoActaEntrega.EN_ARMADO) continue;
    const previa = ultimas.get(acta.momento);
    if (!previa || acta.version > previa.version) {
      ultimas.set(acta.momento, acta);
    }
  }
  return new Set([...ultimas.values()].map(({ id }) => id));
}
