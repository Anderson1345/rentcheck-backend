import type { TipoHecho } from '@prisma/client';
import {
  GRUPO_DE_HECHO,
  type GrupoHistoria,
} from '../historia/grupos-historia';

/** En este orden salen siempre. */
export const SECCIONES_EXPEDIENTE = [
  'CONTRATO',
  'PAGOS',
  'AVISOS_COBRO',
  'SERVICIOS',
  'ARREGLOS',
  'ENTREGA',
  'DESACUERDOS',
  'ACUERDOS',
  'SOPORTES',
] as const;
export type SeccionExpediente = (typeof SECCIONES_EXPEDIENTE)[number];

export const TITULO_DE_SECCION: Record<SeccionExpediente, string> = {
  CONTRATO: 'Contrato y cambios',
  PAGOS: 'Pagos y recibos',
  AVISOS_COBRO: 'Avisos de cobro',
  SERVICIOS: 'Servicios y repartos',
  ARREGLOS: 'Arreglos',
  ENTREGA: 'Entrega y devolución',
  DESACUERDOS: 'Desacuerdos',
  ACUERDOS: 'Acuerdos de pago',
  SOPORTES: 'Soportes',
};

const DE_GRUPO: Record<GrupoHistoria, SeccionExpediente> = {
  CONTRATO: 'CONTRATO',
  PAGOS: 'PAGOS',
  SERVICIOS: 'SERVICIOS',
  ARREGLOS: 'ARREGLOS',
};

/** Los que no van con su grupo. `null`: esa sección lo cuenta desde su tabla, con más detalle, o no va. */
const APARTE: Partial<Record<TipoHecho, SeccionExpediente | null>> = {
  AVISO_COBRO_ABIERTO: 'AVISOS_COBRO',
  RECIBO_EMITIDO: null,
  PAZ_Y_SALVO_EMITIDO: null,
  DESACUERDO_ABIERTO: null,
  DESACUERDO_VERSION_AGREGADA: null,
  DESACUERDO_RESUELTO: null,
  ACUERDO_PROPUESTO: 'ACUERDOS',
  ACUERDO_CAMBIO_ESTADO: 'ACUERDOS',
  ACUERDO_TERMINAR_PEDIDO: 'ACUERDOS',
  ACUERDO_TERMINAR_NO_ACEPTADO: 'ACUERDOS',
  ENTREGA_ENVIADA: null,
  ENTREGA_RESPONDIDA: null,
  FOTO_INVENTARIO_AGREGADA: null,
  SOPORTE_GUARDADO: null,
  SOPORTE_RETIRADO: null,
  EXPEDIENTE_PEDIDO: null,
  // Lo que alguien opina no prueba nada de la cuenta ni del contrato (BK4).
  OPINION_ENVIADA: null,
  OPINION_CAMBIADA: null,
  OPINION_RETIRADA: null,
  OPINION_RESPONDIDA: null,
};

export function seccionDeHecho(tipo: TipoHecho): SeccionExpediente | null {
  const aparte = APARTE[tipo];
  return aparte === undefined ? DE_GRUPO[GRUPO_DE_HECHO[tipo]] : aparte;
}
