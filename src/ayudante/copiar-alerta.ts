import { PermisoAyudante, type Prisma, TipoAlerta } from '@prisma/client';

const { PAGOS, ARREGLOS, CONTRATOS } = PermisoAyudante;

/**
 * Qué permiso hace falta para que una alerta de quien arrienda también le llegue a quien le ayuda (BK4 J3). `null`: no le
 * llega, porque no puede hacer nada con ella o habla de lo que no puede ver. Un tipo nuevo no compila hasta decidirlo.
 */
export const PERMISO_DE_ALERTA: Record<TipoAlerta, PermisoAyudante | null> = {
  PAGO_REPORTADO: PAGOS,
  INQUILINO_EN_MORA: PAGOS,
  // Nadie los revisa, pero cambian lo que se debe: quien cobra tiene que saberlo para no cobrarlo otra vez.
  PAGO_EN_LINEA_APROBADO: PAGOS,
  PAGO_EN_LINEA_POR_ACLARAR: PAGOS,
  PAGO_EN_LINEA_DEVUELTO: PAGOS,

  SOLICITUD_MANTENIMIENTO_CREADA: ARREGLOS,
  SOLICITUD_MANTENIMIENTO_SIN_ATENDER: ARREGLOS,
  ARREGLO_SEGUIMIENTO: ARREGLOS,
  ARREGLO_REABIERTO: ARREGLOS,

  CONTRATO_PROXIMO_A_VENCER: CONTRATOS,
  CONTRATO_POR_DECIDIR: CONTRATOS,
  CONTRATO_PRORROGADO_AUTOMATICAMENTE: CONTRATOS,
  CONTRATO_VINCULADO_POR_INQUILINO: CONTRATOS,
  AJUSTE_IPC_PENDIENTE: CONTRATOS,
  AVISO_NO_RENOVACION_DADO: CONTRATOS,
  AVISO_NO_RENOVACION_CANCELADO: CONTRATOS,

  // Solo las responde el dueño: desacuerdos, cobros, acuerdos, paz y salvo, terminar antes, entregas, repartos.
  DESACUERDO_ABIERTO: null,
  DESACUERDO_NUEVA_VERSION: null,
  DESACUERDO_RESUELTO: null,
  COBRO_ARREGLO_PROPUESTO: null,
  COBRO_ARREGLO_RESPONDIDO: null,
  COBRO_ARREGLO_RETIRADO: null,
  COBRO_ARREGLO_PERDONADO: null,
  DESCUENTO_QUITAR_PEDIDO: null,
  DESCUENTO_QUITAR_RESPONDIDO: null,
  ACUERDO_PROPUESTO: null,
  ACUERDO_RESPONDIDO: null,
  ACUERDO_RETIRADO: null,
  ACUERDO_TERMINAR_PEDIDO: null,
  ACUERDO_TERMINAR_NO_ACEPTADO: null,
  ACUERDO_TERMINADO: null,
  ACUERDO_CUMPLIDO: null,
  CUOTA_POR_VENCER: null,
  CUOTA_VENCIDA: null,
  ANULACION_PAZ_Y_SALVO_PEDIDA: null,
  ANULACION_PAZ_Y_SALVO_RESPONDIDA: null,
  TERMINACION_ANTICIPADA_SOLICITADA: null,
  TERMINACION_ANTICIPADA_CANCELADA: null,
  TERMINACION_ANTICIPADA_CONFIRMADA: null,
  ENTREGA_ENVIADA: null,
  ENTREGA_RESPONDIDA: null,
  ENTREGA_SIN_RESPONDER: null,
  REGLA_REPARTO_CAMBIADA: null,
  PARTE_ENVIADA: null,
  PARTE_CAMBIO: null,
  PARTE_DICHA: null,
  PARTE_RESPONDIDA: null,
  PARTE_RECLAMADA: null,
  RECLAMO_RESPONDIDO: null,

  // De la cuenta, del portal y de las opiniones.
  INQUILINO_CERRO_CUENTA: null,
  INVITACION_ARRIENDO_MARCADA: null,
  INVITACION_ARRIENDO_TOMADA: null,
  INVITACION_ARRIENDO_RESPONDIDA: null,
  INVITACION_ARRIENDO_ANULADA: null,
  ANUNCIO_POR_CONFIRMAR: null,
  ANUNCIO_EN_REVISION: null,
  ANUNCIO_REVISADO: null,
  ANUNCIO_ARRENDADO: null,
  BUSQUEDA_CON_ANUNCIOS: null,
  CONVERSACION_NUEVA: null,
  CONVERSACION_CERRADA: null,
  MENSAJE_NUEVO: null,
  WHATSAPP_COMPARTIDO: null,
  VISITA_PROPUESTA: null,
  VISITA_RESPONDIDA: null,
  VISITA_CANCELADA: null,
  VISITA_HOY: null,
  CONTRATO_PARA_ACEPTAR: null,
  AYUDANTE_ACEPTO: null,
  AYUDANTE_SE_CERRO: null,
  OPINIONES_LISTAS: null,
  OPINION_RESPONDIDA: null,
  HISTORIAL_COMPARTIDO: null,

  // Solo le llegan a quien vive ahí.
  RECORDATORIO_PAGO_PROXIMO: null,
  PAGO_APROBADO: null,
  PAGO_RECHAZADO: null,
  PAGO_ANULADO: null,
  PAGO_ANOTADO: null,
  MANTENIMIENTO_CAMBIO_ESTADO: null,
  ARREGLO_ANOTADO: null,
  ARREGLO_VISITA: null,
  PRORROGA_APLICADA: null,
  INCREMENTO_APLICADO: null,
};

/**
 * La misma alerta para cada persona que le ayuda a ese arrendador con ese permiso, con el mismo cliente (o transacción) que
 * la original. Una sola consulta, y solo en los tipos que les sirven.
 */
export async function copiarAQuienAyuda(
  db: Pick<Prisma.TransactionClient, 'alerta' | 'accesoAyudante'>,
  alerta: Prisma.AlertaUncheckedCreateInput,
): Promise<void> {
  const permiso = PERMISO_DE_ALERTA[alerta.tipo];
  if (!alerta.arrendador_id || !permiso) return;
  const accesos = await db.accesoAyudante.findMany({
    where: {
      arrendador_id: alerta.arrendador_id,
      quitado_en: null,
      aceptado_en: { not: null },
      permisos: { has: permiso },
    },
    select: { id: true, ayudante_id: true },
  });
  if (accesos.length === 0) return;
  await db.alerta.createMany({
    data: accesos.map(({ id, ayudante_id }) => ({
      ...alerta,
      arrendador_id: ayudante_id,
      acceso_ayudante_id: id,
    })),
  });
}

/** Las copias de un acceso que ya se quitó no se le muestran ni se le mandan a nadie. */
export const DE_ACCESOS_VIVOS = {
  OR: [{ acceso_ayudante_id: null }, { acceso_ayudante: { quitado_en: null } }],
} satisfies Prisma.AlertaWhereInput;
