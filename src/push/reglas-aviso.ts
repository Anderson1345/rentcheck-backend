import {
  GrupoAviso,
  RolSolicitante,
  TipoAlerta,
  UrgenciaMantenimiento,
} from '@prisma/client';

const GRUPOS_POR_ROL = {
  ARRENDADOR: [
    GrupoAviso.PAGOS,
    GrupoAviso.URGENTE,
    GrupoAviso.VENCIMIENTOS,
    GrupoAviso.MENSAJES,
  ],
  INQUILINO: [
    GrupoAviso.PAGOS,
    GrupoAviso.ARREGLOS,
    GrupoAviso.CONTRATO,
    GrupoAviso.MENSAJES,
  ],
} as const satisfies Record<RolSolicitante, GrupoAviso[]>;

export const gruposDe = (rol: RolSolicitante): readonly GrupoAviso[] =>
  GRUPOS_POR_ROL[rol];

interface ReglaDeAviso {
  ARRENDADOR: (typeof GRUPOS_POR_ROL)['ARRENDADOR'][number];
  INQUILINO: (typeof GRUPOS_POR_ROL)['INQUILINO'][number];
  titulo: string;
  /** Se lee con la pantalla bloqueada: sin valores, nombres, cédulas, direcciones ni fechas. */
  cuerpo: string;
}

const pagos = (titulo: string, cuerpo: string): ReglaDeAviso => ({
  ARRENDADOR: 'PAGOS',
  INQUILINO: 'PAGOS',
  titulo,
  cuerpo,
});
const contrato = (titulo: string, cuerpo: string): ReglaDeAviso => ({
  ARRENDADOR: 'VENCIMIENTOS',
  INQUILINO: 'CONTRATO',
  titulo,
  cuerpo,
});
const arreglos = (titulo: string, cuerpo: string): ReglaDeAviso => ({
  ARRENDADOR: 'URGENTE',
  INQUILINO: 'ARREGLOS',
  titulo,
  cuerpo,
});
const desacuerdo = (titulo: string, cuerpo: string): ReglaDeAviso => ({
  ARRENDADOR: 'URGENTE',
  INQUILINO: 'PAGOS',
  titulo,
  cuerpo,
});

const portal = (titulo: string, cuerpo: string): ReglaDeAviso => ({
  ARRENDADOR: 'MENSAJES',
  INQUILINO: 'MENSAJES',
  titulo,
  cuerpo,
});

/** Grupo y texto de cada alerta. Un tipo nuevo no compila hasta que se decide aquí. */
export const AVISOS: Record<TipoAlerta, ReglaDeAviso> = {
  AJUSTE_IPC_PENDIENTE: contrato(
    'Aumento del arriendo',
    'Ya puedes revisar el aumento de un arriendo.',
  ),
  INQUILINO_EN_MORA: pagos(
    'Pago pendiente',
    'Hay un mes de arriendo vencido. Ábrelo para ver cuál.',
  ),
  CONTRATO_PROXIMO_A_VENCER: contrato(
    'Contrato por vencer',
    'Un contrato está cerca de su fecha de fin.',
  ),
  CONTRATO_POR_DECIDIR: contrato(
    'Contrato por decidir',
    'Se acerca la fecha para avisar si un contrato no sigue.',
  ),
  RECORDATORIO_PAGO_PROXIMO: pagos(
    'Pago del arriendo',
    'Se acerca la fecha de pago del arriendo.',
  ),
  SOLICITUD_MANTENIMIENTO_SIN_ATENDER: arreglos(
    'Arreglo sin respuesta',
    'Hay un arreglo que sigue sin respuesta.',
  ),
  TERMINACION_ANTICIPADA_SOLICITADA: contrato(
    'Terminar antes el contrato',
    'Te pidieron terminar el contrato antes de tiempo. Falta tu respuesta.',
  ),
  TERMINACION_ANTICIPADA_CANCELADA: contrato(
    'Terminar antes el contrato',
    'Se canceló la solicitud de terminar antes. El contrato sigue igual.',
  ),
  TERMINACION_ANTICIPADA_CONFIRMADA: contrato(
    'Terminar antes el contrato',
    'Quedó confirmado que el contrato termina antes de tiempo.',
  ),
  AVISO_NO_RENOVACION_DADO: contrato(
    'El contrato no sigue',
    'Te avisaron que el contrato no se va a renovar.',
  ),
  AVISO_NO_RENOVACION_CANCELADO: contrato(
    'El contrato sigue',
    'Se canceló el aviso de no renovar el contrato.',
  ),
  CONTRATO_PRORROGADO_AUTOMATICAMENTE: contrato(
    'Contrato prorrogado',
    'Un contrato siguió por otro período.',
  ),
  CONTRATO_VINCULADO_POR_INQUILINO: contrato(
    'Contrato vinculado',
    'La persona que vive en tu unidad ya ve el contrato en su cuenta.',
  ),
  PAGO_APROBADO: pagos('Pago aprobado', 'Tu pago fue aprobado.'),
  PAGO_RECHAZADO: pagos(
    'Pago no aprobado',
    'Un pago que reportaste no fue aprobado. Mira el motivo.',
  ),
  PAGO_ANULADO: pagos('Pago anulado', 'Se anuló un pago. Mira el motivo.'),
  SOLICITUD_MANTENIMIENTO_CREADA: arreglos(
    'Arreglo pedido',
    'Te pidieron un arreglo en una de tus unidades.',
  ),
  MANTENIMIENTO_CAMBIO_ESTADO: arreglos(
    'Tu arreglo cambió',
    'Hay novedades en un arreglo que pediste.',
  ),
  ARREGLO_ANOTADO: arreglos(
    'Arreglo anotado',
    'Quien te arrienda anotó un arreglo de tu vivienda.',
  ),
  ARREGLO_VISITA: arreglos(
    'Visita por un arreglo',
    'Cambió la visita de un arreglo. Ábrelo para ver cuándo.',
  ),
  ARREGLO_SEGUIMIENTO: arreglos(
    'Novedad en un arreglo',
    'Hay algo nuevo en un arreglo. Ábrelo para verlo.',
  ),
  ARREGLO_REABIERTO: arreglos(
    'Un arreglo sigue dañado',
    'Quien vive ahí dice que un arreglo no quedó bien.',
  ),
  COBRO_ARREGLO_PROPUESTO: arreglos(
    'Un arreglo espera tu respuesta',
    'Hay una propuesta sobre quién paga un arreglo. Mírala y responde.',
  ),
  COBRO_ARREGLO_RESPONDIDO: arreglos(
    'Respondieron tu propuesta',
    'Ya hay respuesta sobre quién paga un arreglo.',
  ),
  COBRO_ARREGLO_RETIRADO: arreglos(
    'Propuesta retirada',
    'Se retiró la propuesta sobre quién paga un arreglo.',
  ),
  COBRO_ARREGLO_PERDONADO: arreglos(
    'Ya no debes un arreglo',
    'Quien te arrienda perdonó lo que faltaba de un arreglo.',
  ),
  DESCUENTO_QUITAR_PEDIDO: arreglos(
    'Un descuento espera tu respuesta',
    'Piden quitar lo que falta por descontar del arriendo. Mira y responde.',
  ),
  DESCUENTO_QUITAR_RESPONDIDO: arreglos(
    'Respondieron sobre un descuento',
    'Ya hay respuesta sobre quitar un descuento del arriendo.',
  ),
  ENTREGA_ENVIADA: contrato(
    'Fotos del lugar',
    'Te enviaron cómo está el lugar. Míralo y responde.',
  ),
  ENTREGA_RESPONDIDA: contrato(
    'Respondieron la entrega',
    'Ya hay respuesta sobre cómo está el lugar.',
  ),
  ENTREGA_SIN_RESPONDER: contrato(
    'Falta tu respuesta',
    'Todavía puedes decir cómo recibiste o devolviste el lugar.',
  ),
  PRORROGA_APLICADA: contrato(
    'Contrato prorrogado',
    'Se prorrogó el contrato. Mira hasta cuándo va.',
  ),
  INCREMENTO_APLICADO: contrato(
    'Cambio en el arriendo',
    'Cambió el valor del arriendo. Mira desde cuándo.',
  ),
  PAGO_ANOTADO: pagos(
    'Pago anotado',
    'Anotaron un pago tuyo. Revisa si está bien.',
  ),
  PAGO_REPORTADO: pagos(
    'Pago por revisar',
    'Reportaron un pago del arriendo. Ábrelo para revisarlo.',
  ),
  DESACUERDO_ABIERTO: desacuerdo(
    'Desacuerdo en un pago',
    'Hay dos versiones distintas de un pago. Mira qué falta.',
  ),
  DESACUERDO_NUEVA_VERSION: desacuerdo(
    'Desacuerdo en un pago',
    'La otra parte agregó información sobre un pago.',
  ),
  DESACUERDO_RESUELTO: pagos(
    'Desacuerdo cerrado',
    'Se cerró el desacuerdo sobre un pago.',
  ),
  INVITACION_ARRIENDO_MARCADA: contrato(
    'Respondieron tu invitación',
    'Se respondió desde el enlace que compartiste. Mira qué se marcó.',
  ),
  INVITACION_ARRIENDO_TOMADA: contrato(
    '¿Es quien te arrienda?',
    'Alguien tomó tu invitación. Mira quién es y responde.',
  ),
  INVITACION_ARRIENDO_RESPONDIDA: contrato(
    'Respondieron tu solicitud',
    'Ya hay respuesta sobre la invitación que tomaste.',
  ),
  INVITACION_ARRIENDO_ANULADA: contrato(
    'Se anuló una invitación',
    'Ya no sigue la invitación que tomaste para llevar un arriendo.',
  ),
  ANUNCIO_POR_CONFIRMAR: contrato(
    '¿El lugar sigue libre?',
    'Confírmalo para que tu anuncio se siga viendo.',
  ),
  ANUNCIO_EN_REVISION: contrato(
    'Tu anuncio está en revisión',
    'Por ahora no se ve. Ábrelo para saber por qué y contar tu versión.',
  ),
  ANUNCIO_REVISADO: contrato(
    'Ya revisamos tu anuncio',
    'Ábrelo para ver cómo quedó.',
  ),
  ANUNCIO_ARRENDADO: portal(
    'Ya se arrendó',
    'Un lugar por el que preguntaste ya no está disponible.',
  ),
  BUSQUEDA_CON_ANUNCIOS: portal(
    'Hay algo para ti',
    'Salió un lugar como el que buscas. Ábrelo para verlo.',
  ),
  CONVERSACION_NUEVA: portal(
    'Preguntaron por tu anuncio',
    'Alguien quiere saber de un lugar que arriendas.',
  ),
  CONVERSACION_CERRADA: portal(
    'Conversación cerrada',
    'Se cerró una conversación. Todavía puedes leerla.',
  ),
  MENSAJE_NUEVO: portal('Mensaje nuevo', 'Te escribieron. Ábrelo para leerlo.'),
  WHATSAPP_COMPARTIDO: portal(
    'Compartieron su WhatsApp',
    'Ya puedes ver el WhatsApp en la conversación.',
  ),
  VISITA_PROPUESTA: portal(
    'Escoge cuándo visitar',
    'Te propusieron horarios para una visita. Escoge uno.',
  ),
  VISITA_RESPONDIDA: portal(
    'Respondieron la visita',
    'Ya hay respuesta sobre los horarios que propusiste.',
  ),
  VISITA_CANCELADA: portal(
    'Visita cancelada',
    'Se canceló una visita. Ábrela para ver qué sigue.',
  ),
  VISITA_HOY: portal('Hoy tienes una visita', 'Ábrela para ver a qué hora es.'),
  CONTRATO_PARA_ACEPTAR: contrato(
    'Tu contrato está listo',
    'Míralo completo y responde si estás de acuerdo.',
  ),
  INQUILINO_CERRO_CUENTA: contrato(
    'Cuenta cerrada',
    'La persona que vive en una de tus unidades cerró su cuenta.',
  ),
  ANULACION_PAZ_Y_SALVO_PEDIDA: pagos(
    'Paz y salvo',
    'Te piden anular un paz y salvo. Sigue vigente mientras no respondas.',
  ),
  ANULACION_PAZ_Y_SALVO_RESPONDIDA: pagos(
    'Paz y salvo',
    'Respondieron si aceptan anular un paz y salvo.',
  ),
  REGLA_REPARTO_CAMBIADA: pagos(
    'Reparto de servicios',
    'Cambió cómo se reparte un servicio. Mira desde cuándo.',
  ),
  ACUERDO_PROPUESTO: pagos(
    'Una propuesta espera tu respuesta',
    'Proponen pagar por cuotas lo que se debe. Mírala y responde.',
  ),
  ACUERDO_RESPONDIDO: pagos(
    'Respondieron tu propuesta',
    'Ya hay respuesta sobre el acuerdo de pago.',
  ),
  ACUERDO_RETIRADO: pagos(
    'Propuesta retirada',
    'Se retiró la propuesta de acuerdo de pago.',
  ),
  ACUERDO_TERMINAR_PEDIDO: pagos(
    'Piden terminar un acuerdo',
    'Piden terminar el acuerdo de pago. Mira y responde.',
  ),
  ACUERDO_TERMINAR_NO_ACEPTADO: pagos(
    'El acuerdo sigue',
    'No aceptaron terminar el acuerdo de pago.',
  ),
  ACUERDO_TERMINADO: pagos(
    'Acuerdo terminado',
    'Se terminó el acuerdo de pago. Mira cómo quedó la cuenta.',
  ),
  ACUERDO_CUMPLIDO: pagos(
    'Acuerdo cumplido',
    'Se pagó la última cuota del acuerdo de pago.',
  ),
  CUOTA_POR_VENCER: pagos(
    'Se acerca una cuota',
    'Pronto vence una cuota del acuerdo de pago.',
  ),
  CUOTA_VENCIDA: pagos(
    'Cuota vencida',
    'Se venció una cuota del acuerdo de pago. Ábrelo para verla.',
  ),
  PARTE_ENVIADA: pagos(
    'Tu parte de un recibo',
    'Ya puedes ver tu parte de un recibo compartido.',
  ),
  PARTE_CAMBIO: pagos(
    'Cambió un reparto',
    'Cambió tu parte de un recibo compartido. Mira la diferencia.',
  ),
  PARTE_DICHA: pagos(
    'Parte de un recibo',
    'Alguien dice que ya dio su parte de un recibo. Confirma si la recibiste.',
  ),
  PARTE_RESPONDIDA: pagos(
    'Tu parte de un recibo',
    'Respondieron sobre la parte que diste de un recibo.',
  ),
  PARTE_RECLAMADA: pagos(
    'Parte de un recibo',
    'Alguien no está de acuerdo con su parte de un recibo. Mira el motivo.',
  ),
  RECLAMO_RESPONDIDO: pagos(
    'Respuesta sobre tu parte',
    'Respondieron lo que contaste sobre tu parte de un recibo.',
  ),
  AYUDANTE_ACEPTO: contrato(
    'Aceptaron ayudarte',
    'La persona que invitaste ya puede ayudarte con tus arriendos.',
  ),
  AYUDANTE_SE_CERRO: contrato(
    'Cambió quién ayuda',
    'Se cerró un acceso para ayudar con unos arriendos.',
  ),
  OPINIONES_LISTAS: contrato(
    'Ya puedes ver las opiniones',
    'Salieron las opiniones de un arriendo que terminó.',
  ),
  OPINION_RESPONDIDA: contrato(
    'Respondieron tu opinión',
    'Quien te arrendaba respondió lo que opinaste del lugar.',
  ),
  HISTORIAL_COMPARTIDO: portal(
    'Te compartieron un historial',
    'Ábrelo en la conversación. Solo se ve por unos días.',
  ),
  PAGO_EN_LINEA_APROBADO: pagos(
    'Pago de prueba aprobado',
    'Se aprobó un pago de prueba en línea. No entró plata de verdad.',
  ),
  PAGO_EN_LINEA_POR_ACLARAR: pagos(
    'Pago de prueba por aclarar',
    'Un pago de prueba en línea no se pudo aplicar. Ábrelo para ver por qué.',
  ),
  PAGO_EN_LINEA_DEVUELTO: pagos(
    'Pago de prueba devuelto',
    'Se devolvió un pago de prueba en línea. Mira cómo quedó la cuenta.',
  ),
};

const HORA_BOGOTA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Bogota',
  hour: 'numeric',
  hourCycle: 'h23',
});

/** De 9 p. m. a 7 a. m. en Bogotá. */
export function esDeNoche(ahora: Date): boolean {
  const hora = Number(HORA_BOGOTA.format(ahora));
  return hora >= 21 || hora < 7;
}

const DESACUERDO_SIN_CERRAR: TipoAlerta[] = [
  TipoAlerta.DESACUERDO_ABIERTO,
  TipoAlerta.DESACUERDO_NUEVA_VERSION,
];

/** Lo único que puede despertar a alguien: un arreglo de urgencia alta recién pedido o un desacuerdo, a quien arrienda. */
export function puedeSalirDeNoche(
  rol: RolSolicitante,
  tipo: TipoAlerta,
  urgencia: UrgenciaMantenimiento | undefined,
): boolean {
  return (
    rol === RolSolicitante.ARRENDADOR &&
    (DESACUERDO_SIN_CERRAR.includes(tipo) ||
      (tipo === TipoAlerta.SOLICITUD_MANTENIMIENTO_CREADA &&
        urgencia === UrgenciaMantenimiento.ALTO))
  );
}
