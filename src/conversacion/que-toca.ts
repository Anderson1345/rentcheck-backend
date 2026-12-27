import {
  EstadoConversacion,
  EstadoVisita,
  RolSolicitante,
} from '@prisma/client';

export const QUE_TOCA = [
  'ACEPTAR_CONTRATO',
  'ESCOGER_HORARIO',
  'PROPONER_OTRO_HORARIO',
  'RESPONDER',
  'IR_A_LA_VISITA',
  'ESPERAR',
  'NADA',
] as const;
export type QueToca = (typeof QUE_TOCA)[number];

export interface LoQueHay {
  estado: EstadoConversacion;
  /** Solo el bloqueo propio: el de la otra persona no se le deja notar a nadie. */
  la_bloqueaste: boolean;
  /** Quién escribió el último mensaje. */
  ultimo_autor: RolSolicitante | null;
  /** La última visita. */
  visita: {
    estado: EstadoVisita;
    horarios: Date[];
    escogido: Date | null;
  } | null;
  /** Salió un contrato de aquí y quien preguntó no lo ha aceptado. */
  contrato_por_aceptar: boolean;
}

/** Lo primero que le toca hacer a cada quien. Lo que ya pasó no le toca a nadie. Pura. */
export function queToca(
  rol: RolSolicitante,
  {
    estado,
    la_bloqueaste,
    ultimo_autor,
    visita,
    contrato_por_aceptar,
  }: LoQueHay,
  ahora: Date,
): QueToca {
  if (la_bloqueaste) return 'NADA';
  // También cerrada: el contrato la sigue esperando.
  if (rol === RolSolicitante.INQUILINO && contrato_por_aceptar) {
    return 'ACEPTAR_CONTRATO';
  }
  if (estado === EstadoConversacion.CERRADA) return 'NADA';
  const porVenir = (horario: Date | null) =>
    horario !== null && horario.getTime() > ahora.getTime();
  const propuesta = visita?.estado === EstadoVisita.PROPUESTA;
  const sePuedeEscoger = propuesta && visita.horarios.some(porVenir);
  if (rol === RolSolicitante.INQUILINO && sePuedeEscoger) {
    return 'ESCOGER_HORARIO';
  }
  if (
    rol === RolSolicitante.ARRENDADOR &&
    (visita?.estado === EstadoVisita.NINGUNO_SIRVE ||
      (propuesta && !sePuedeEscoger))
  ) {
    return 'PROPONER_OTRO_HORARIO';
  }
  if (ultimo_autor !== null && ultimo_autor !== rol) return 'RESPONDER';
  return visita?.estado === EstadoVisita.CONFIRMADA && porVenir(visita.escogido)
    ? 'IR_A_LA_VISITA'
    : 'ESPERAR';
}
