import type {
  ConceptoPago,
  EstadoAcuerdoPago,
  EstadoVisita,
  MotivoCierreAnuncio,
  TipoHecho,
  TipoServicio,
  TipoSoporte,
} from '@prisma/client';
import type { DatosDeHecho, PagoEnHecho } from '../hecho/hecho.tipos';
import { fechaLarga, mesYAnio, montoEnPesos } from '../recibo/formato-recibo';
import { conDe, NOMBRE_SERVICIO } from '../servicio/reparto/textos-reparto';

const dia = (texto: string) => fechaLarga(new Date(`${texto}T00:00:00Z`));
const mes = (texto: string) =>
  mesYAnio(new Date(`${texto.slice(0, 7)}-01T00:00:00Z`));

const unPago = (p: PagoEnHecho) => {
  const valor = montoEnPesos(p.monto_centavos);
  // Lo que se paga en línea es siempre de prueba (BK4): se dice donde se nombre.
  if (p.medio === 'EN_LINEA') {
    return `un pago de prueba de ${valor} ${porQue(p.concepto ?? 'CANON', p.periodo)}`;
  }
  switch (p.concepto ?? 'CANON') {
    case 'CANON':
      return `un pago de ${valor} de ${mes(p.periodo)}`;
    case 'SALDO_ANTERIOR':
      return `un abono de ${valor} al saldo de antes`;
    case 'ARREGLO':
      return `un pago de ${valor} por un arreglo`;
    case 'CUOTA_ACUERDO':
      return `un pago de ${valor} de una cuota del acuerdo`;
  }
};
function porQue(concepto: ConceptoPago, periodo?: string): string {
  switch (concepto) {
    case 'CANON':
      return periodo ? `de ${mes(periodo)}` : 'de un mes';
    case 'SALDO_ANTERIOR':
      return 'del saldo de antes';
    case 'ARREGLO':
      return 'de un arreglo';
    case 'CUOTA_ACUERDO':
      return 'de una cuota del acuerdo';
  }
}
const elPago = (p: PagoEnHecho) => unPago(p).replace(/^un /, 'el ');

const servicioDe = (f: { servicio: TipoServicio; mes: string }) =>
  `${NOMBRE_SERVICIO[f.servicio]} de ${mes(f.mes)}`;

const SOPORTE: Record<TipoSoporte, string> = {
  RESPUESTA_EMPRESA: 'la respuesta de una empresa',
  COMUNICACION: 'una comunicación',
  OTRO: 'un documento',
};

const ESTADO_ARREGLO = {
  PENDIENTE: 'pendiente',
  EN_PROCESO: 'en proceso',
  RESUELTO: 'resuelto',
};
const ACUERDO: Record<EstadoAcuerdoPago, string> = {
  PROPUESTO: 'se propuso',
  VIGENTE: 'quedó vigente',
  CUMPLIDO: 'quedó cumplido',
  NO_ACEPTADO: 'no se aceptó',
  RETIRADO: 'se retiró',
  REEMPLAZADO: 'se cambió por otro',
  TERMINADO: 'se terminó antes de completarse',
};
const CIERRE_ANUNCIO: Record<MotivoCierreAnuncio, string> = {
  SE_ARRENDO: 'Se cerró el anuncio porque el lugar se arrendó.',
  LO_QUITO: 'Se quitó el anuncio.',
  REPORTES: 'RentCheck cerró el anuncio después de revisar unos reportes.',
};
const VISITA: Record<EstadoVisita, string> = {
  PROPUESTA: 'Se propuso una visita.',
  CONFIRMADA: 'Se confirmó una visita.',
  NINGUNO_SIRVE: 'Ningún horario de la visita sirvió.',
  CANCELADA: 'Se canceló una visita.',
  REEMPLAZADA: 'Se cambiaron los horarios de una visita.',
  NO_VINO: 'Se anotó que nadie llegó a una visita.',
};
const FRANJA = { MANANA: 'mañana', TARDE: 'tarde' };
const SEGUIMIENTO = {
  NOTA: 'una nota',
  FOTO: 'una foto',
  FACTURA: 'una factura',
};
const MODO = {
  QUIEN_VIVE_AHI: 'lo paga quien vive ahí',
  SE_REPARTE: 'se reparte',
  VA_EN_EL_ARRIENDO: 'va en el arriendo',
  NO_HAY: 'no hay',
};

/**
 * Qué pasó, en una frase. No dice quién (eso va aparte y solo si se sabe) ni quién tiene la razón. Un tipo nuevo no
 * compila hasta que se escribe aquí.
 */
const MOMENTO = { ENTREGA: 'entrega', DEVOLUCION: 'devolución' };

export const TEXTO_DE_HECHO: {
  [T in TipoHecho]: (datos: DatosDeHecho[T]) => string;
} = {
  PAGO_REPORTADO: ({ despues }) =>
    `Se reportó ${unPago(despues)}.${despues.estado === 'APROBADO' ? ' Está aprobado.' : ''}`,
  PAGO_REEMPLAZADO: () => 'Un reporte de pago se cambió por otro.',
  PAGO_APROBADO: ({ despues }) => `Se aprobó ${elPago(despues)}.`,
  PAGO_NO_APROBADO: ({ despues }) => `No se aprobó ${elPago(despues)}.`,
  PAGO_ANOTADO: ({ despues }) => `Se anotó ${unPago(despues)}.`,
  PAGO_RESPONDIDO: ({ despues }) =>
    despues.respuesta === 'CONFIRMO'
      ? 'Se confirmó un pago anotado.'
      : 'Se respondió que un pago anotado no fue así.',
  PAGO_ANULADO: ({ despues }) => `Se anuló ${elPago(despues)}.`,
  RECIBO_EMITIDO: ({ despues }) => `Salió el recibo número ${despues.numero}.`,
  PAZ_Y_SALVO_EMITIDO: ({ despues }) =>
    `Salió el paz y salvo número ${despues.numero}.`,
  ANULACION_PAZ_Y_SALVO_PEDIDA: ({ despues }) =>
    `Se pidió anular el paz y salvo número ${despues.numero}. Sigue vigente.`,
  ANULACION_PAZ_Y_SALVO_RETIRADA: ({ despues }) =>
    `Se retiró la solicitud de anular el paz y salvo número ${despues.numero}.`,
  ANULACION_PAZ_Y_SALVO_NO_ACEPTADA: ({ despues }) =>
    `No se aceptó anular el paz y salvo número ${despues.numero}. Sigue vigente.`,
  PAZ_Y_SALVO_ANULADO: ({ despues }) =>
    `Se anuló el paz y salvo número ${despues.numero}, con el acuerdo de las dos partes.`,
  DESACUERDO_ABIERTO: () => 'Se abrió un desacuerdo: hay dos versiones.',
  DESACUERDO_VERSION_AGREGADA: ({ despues }) =>
    `Se agregó una versión al desacuerdo${despues.con_foto ? ', con foto' : ''}.`,
  DESACUERDO_RESUELTO: () => 'Se cerró el desacuerdo.',
  SALDO_ANTERIOR_CORREGIDO: ({ antes, despues }) => {
    const desde =
      despues.cuentas_desde &&
      `Las cuentas empiezan en ${mes(despues.cuentas_desde)}.`;
    if (
      desde &&
      antes.saldo_anterior_centavos === despues.saldo_anterior_centavos
    ) {
      return desde;
    }
    const saldo = `El saldo de antes quedó en ${montoEnPesos(despues.saldo_anterior_centavos ?? 0)}.`;
    return desde ? `${saldo} ${desde}` : saldo;
  },
  CIERRE_ACEPTADO: ({ despues }) =>
    `Se dio por bueno el resumen de ${mes(despues.mes)}.`,
  ENLACE_CREADO: ({ despues }) =>
    despues.proposito === 'VER_RECIBO'
      ? 'Se creó un enlace para ver un recibo.'
      : 'Se creó un enlace para responder un pago.',
  ENLACE_ANULADO: () => 'Se anuló un enlace.',
  ARREGLO_PEDIDO: ({ despues }) =>
    `Se pidió un arreglo${despues.urgencia === 'ALTO' ? ' urgente' : ''}.${despues.estado === 'PENDIENTE' ? '' : ` Está ${ESTADO_ARREGLO[despues.estado]}.`}`,
  ARREGLO_ANOTADO: ({ despues }) =>
    `Se anotó un arreglo${despues.urgencia === 'ALTO' ? ' urgente' : ''}.${despues.estado === 'PENDIENTE' ? '' : ` Está ${ESTADO_ARREGLO[despues.estado]}.`}`,
  ARREGLO_VISITA: ({ despues }) =>
    despues
      ? `La visita de un arreglo quedó para el ${dia(despues.visita_en)}${despues.visita_franja ? `, en la ${FRANJA[despues.visita_franja]}` : ''}.`
      : 'Se quitó la fecha de la visita de un arreglo.',
  ARREGLO_DATOS_CAMBIADOS: () => 'Se completaron los datos de un arreglo.',
  ARREGLO_SEGUIMIENTO: ({ despues }) =>
    `Se agregó ${SEGUIMIENTO[despues.tipo]} a un arreglo.`,
  ARREGLO_QUEDO_BIEN: () => 'Quien vive ahí dijo que un arreglo quedó bien.',
  ARREGLO_REABIERTO: () =>
    'Quien vive ahí dijo que sigue dañado. El arreglo volvió a estar en proceso.',
  COBRO_ARREGLO_PROPUESTO: ({ despues: { sentido, valor_centavos } }) =>
    sentido === 'LO_PAGA_EL_INQUILINO'
      ? `Se propuso que quien vive ahí pague ${montoEnPesos(valor_centavos)} de un arreglo. Falta su respuesta.`
      : `Se pidió descontar del arriendo ${montoEnPesos(valor_centavos)} de un arreglo. Falta la respuesta.`,
  COBRO_ARREGLO_RESPONDIDO: ({
    despues: { estado, sentido, valor_centavos },
  }) => {
    const valor = montoEnPesos(valor_centavos);
    if (estado === 'NO_ACEPTADO') {
      return `No hubo acuerdo sobre ${valor} de un arreglo. No se cobra ni se descuenta.`;
    }
    return sentido === 'LO_PAGA_EL_INQUILINO'
      ? `Quien vive ahí aceptó pagar ${valor} de un arreglo.`
      : `Se aceptó descontar del arriendo ${valor} de un arreglo.`;
  },
  COBRO_ARREGLO_RETIRADO: ({ despues }) =>
    `Se retiró la propuesta de ${montoEnPesos(despues.valor_centavos)} por un arreglo.`,
  COBRO_ARREGLO_PERDONADO: ({ despues }) =>
    `Quien arrienda perdonó ${montoEnPesos(despues.valor_centavos)} que faltaban de un arreglo.`,
  DESCUENTO_QUITAR_PEDIDO: ({ despues }) =>
    `Se pidió quitar ${montoEnPesos(despues.valor_centavos)} que faltan por descontar. Falta la respuesta.`,
  DESCUENTO_QUITAR_RESPONDIDO: ({ despues }) =>
    despues.quitado
      ? `Los dos aceptaron quitar ${montoEnPesos(despues.valor_centavos)} que faltaban por descontar.`
      : 'No se aceptó quitar lo que falta por descontar. Sigue igual.',
  ARREGLO_CAMBIO_ESTADO: ({ despues }) =>
    `Un arreglo pasó a ${ESTADO_ARREGLO[despues.estado]}.`,
  CONTRATO_CREADO: ({ despues }) =>
    `Se guardó el arriendo: ${montoEnPesos(despues.canon_centavos)} al mes, del ${dia(despues.fecha_inicio)} al ${dia(despues.fecha_fin)}.`,
  CONTRATO_VINCULADO: () => 'Quien vive ahí empezó a ver el arriendo.',
  CONTRATO_CORREGIDO: () => 'Se corrigió el arriendo antes de compartirlo.',
  CONTRATO_ACTIVADO: () => 'Empezó el arriendo.',
  CONTRATO_VENCIDO: () => 'El contrato llegó a su fecha de fin.',
  CONTRATO_CANCELADO: () => 'Se canceló el contrato antes de empezar.',
  CONTRATO_TERMINADO: () => 'El contrato terminó antes de la fecha de fin.',
  CONTRATO_APORTADO: () => 'Se guardó una copia del contrato firmado.',
  INCREMENTO_APLICADO: ({ antes, despues }) =>
    `El arriendo pasó de ${montoEnPesos(antes.canon_centavos)} a ${montoEnPesos(despues.canon_centavos)} desde el ${dia(despues.desde)}.`,
  PRORROGA_APLICADA: ({ despues }) =>
    `El contrato siguió hasta el ${dia(despues.fecha_fin)}.`,
  AVISO_NO_RENOVACION_DADO: ({ despues }) =>
    `Se avisó que el contrato no sigue después del ${dia(despues.fecha_fin)}.`,
  AVISO_NO_RENOVACION_CANCELADO: () => 'Se canceló el aviso de no seguir.',
  TERMINACION_SOLICITADA: ({ despues }) =>
    `Se pidió terminar el contrato el ${dia(despues.fecha_efectiva)}.`,
  TERMINACION_CONFIRMADA: ({ despues }) =>
    `Se confirmó terminar el contrato${despues.fecha_efectiva ? ` el ${dia(despues.fecha_efectiva)}` : ''}.`,
  TERMINACION_CANCELADA: () => 'Se canceló la solicitud de terminar antes.',
  ACUERDO_PROPUESTO: ({ despues }) =>
    `Se propuso pagar ${montoEnPesos(despues.total_centavos)} en ${despues.cuotas} cuotas.`,
  ACUERDO_CAMBIO_ESTADO: ({ despues }) =>
    `El acuerdo de pago por ${montoEnPesos(despues.total_centavos)} ${ACUERDO[despues.estado]}.`,
  ACUERDO_TERMINAR_PEDIDO: () => 'Se pidió terminar el acuerdo de pago.',
  ACUERDO_TERMINAR_NO_ACEPTADO: () =>
    'No se aceptó terminar el acuerdo de pago: sigue vigente.',
  // «Abrió», nunca «envió»: es lo único que se sabe.
  AVISO_COBRO_ABIERTO: ({ despues }) =>
    `Quien arrienda abrió ${despues.medio === 'WHATSAPP' ? 'el mensaje de cobro en WhatsApp' : 'la llamada para cobrar'}${despues.mes ? `, por ${mes(despues.mes)}` : ''}.`,
  SOPORTE_GUARDADO: ({ despues }) => `Se guardó ${SOPORTE[despues.tipo]}.`,
  SOPORTE_RETIRADO: ({ despues }) =>
    `Se retiró ${SOPORTE[despues.tipo]} que se había guardado.`,
  EXPEDIENTE_PEDIDO: ({ despues }) =>
    `Pediste el expediente en ${despues.formato}. Solo tú lo ves.`,
  ENTREGA_ENVIADA: ({ despues }) =>
    `Se envió la ${MOMENTO[despues.momento]} del lugar, versión ${despues.version}.`,
  ENTREGA_RESPONDIDA: ({ despues }) =>
    `Quien vive ahí aceptó la ${MOMENTO[despues.momento]} del lugar, versión ${despues.version}, ${despues.notas > 0 ? 'con notas' : 'sin comentarios'}.`,
  FOTO_INVENTARIO_AGREGADA: ({ despues }) =>
    `Se guardó una foto de la ${MOMENTO[despues.momento]} del lugar.`,
  CODIGO_ACCESO_REGENERADO: () => 'Se creó otro código de acceso.',
  CUENTA_CERRADA: () => 'Quien vive ahí cerró su cuenta en RentCheck.',
  FICHA_CAMBIADA: () => 'Cambió la ficha del lugar.',
  FOTO_FICHA_AGREGADA: () => 'Se agregó una foto a la ficha.',
  FOTO_FICHA_CAMBIADA: () => 'Cambió una foto de la ficha.',
  FOTO_FICHA_RETIRADA: () => 'Se retiró una foto de la ficha.',
  SERVICIO_CONFIGURADO: ({ despues }) =>
    `Desde ${mes(despues.desde)}, ${NOMBRE_SERVICIO[despues.servicio]}: ${MODO[despues.modo]}.`,
  FACTURA_SUBIDA: ({ despues }) =>
    `Se subió el recibo ${conDe(servicioDe(despues))} por ${montoEnPesos(despues.valor_centavos)}.`,
  FACTURA_PAGO_ANOTADO: ({ despues }) =>
    `Se anotó que se pagó ${servicioDe(despues)}${despues.con_comprobante ? ', con comprobante' : ''}.`,
  FACTURA_PAGO_CONFIRMADO: ({ despues }) =>
    `Se confirmó que se pagó ${servicioDe(despues)}.`,
  FACTURA_ANULADA: ({ despues }) =>
    `Se anuló el recibo ${conDe(servicioDe(despues))}.`,
  FACTURA_VALOR_CORREGIDO: ({ despues }) =>
    `Se corrigió el valor ${conDe(servicioDe(despues))}.`,
  REGLA_REPARTO_CAMBIADA: ({ despues }) =>
    `Cambió cómo se reparte ${NOMBRE_SERVICIO[despues.servicio]} desde ${mes(despues.desde)}.`,
  PARTE_ENVIADA: ({ antes, despues }) =>
    antes
      ? `La parte ${conDe(servicioDe(despues))} pasó de ${montoEnPesos(antes.valor_centavos)} a ${montoEnPesos(despues.valor_centavos)}.`
      : `La parte ${conDe(servicioDe(despues))} es ${montoEnPesos(despues.valor_centavos)}.`,
  PARTE_DADA: ({ despues }) =>
    `Se dijo que ya se dio la parte ${conDe(servicioDe(despues))}. Falta confirmar.`,
  PARTE_RECIBIDA: ({ despues }) =>
    `Se confirmó que se recibió la parte ${conDe(servicioDe(despues))}.`,
  PARTE_NO_RECIBIDA: ({ despues }) =>
    `Se dijo que no ha llegado la parte ${conDe(servicioDe(despues))}.`,
  PARTE_RECLAMADA: ({ despues }) =>
    `Hubo un reclamo por la parte ${conDe(servicioDe(despues))}.`,
  RECLAMO_RESUELTO: ({ despues }) =>
    `Se respondió el reclamo ${conDe(servicioDe(despues))}: ${despues.resolucion === 'ACEPTADO' ? 'cambió el reparto' : 'la parte queda igual'}.`,
  ANUNCIO_PUBLICADO: () => 'Se publicó el anuncio del lugar.',
  ANUNCIO_CAMBIADO: () => 'Cambió el texto del anuncio.',
  ANUNCIO_PAUSADO: () => 'Se pausó el anuncio.',
  ANUNCIO_ACTIVADO: () => 'El anuncio se volvió a activar.',
  ANUNCIO_CONFIRMADO: () => 'Se confirmó que el lugar sigue libre.',
  ANUNCIO_OCULTO: () => 'El anuncio quedó en revisión por reportes.',
  ANUNCIO_REVISADO: ({ despues }) =>
    despues.resultado === 'VUELVE'
      ? 'Se revisó el anuncio y se puede volver a ver.'
      : 'Se revisó el anuncio y se cerró.',
  ANUNCIO_CERRADO: ({ despues }) => CIERRE_ANUNCIO[despues.motivo],
  CONVERSACION_ABIERTA: () => 'Alguien preguntó por el anuncio.',
  CONVERSACION_CERRADA: () => 'Se cerró una conversación del anuncio.',
  WHATSAPP_COMPARTIDO: () => 'Se compartió un WhatsApp en una conversación.',
  VISITA_PROPUESTA: () => VISITA.PROPUESTA,
  VISITA_CAMBIO_ESTADO: ({ despues }) => VISITA[despues.estado],
  GASTO_ANOTADO: ({ despues }) =>
    `Se anotó un gasto de ${montoEnPesos(despues.valor_centavos)}.`,
  GASTO_CORREGIDO: () => 'Se corrigió un gasto.',
  GASTO_ANULADO: ({ despues }) =>
    `Se anuló un gasto de ${montoEnPesos(despues.valor_centavos)}.`,
  AYUDANTE_INVITADO: () => 'Se invitó a alguien para que ayude.',
  AYUDANTE_ACEPTADO: () => 'La persona invitada aceptó ayudar.',
  AYUDANTE_QUITADO: ({ despues }) =>
    despues.por === 'DUENO'
      ? 'Se le quitó el acceso a alguien que ayudaba.'
      : 'Alguien que ayudaba dejó de hacerlo.',
  OPINION_ENVIADA: () => 'Diste tu opinión de este arriendo.',
  OPINION_CAMBIADA: () => 'Cambiaste tu opinión de este arriendo.',
  OPINION_RETIRADA: () => 'Retiraste tu opinión de este arriendo.',
  OPINION_RESPONDIDA: () => 'Quien arrienda respondió la opinión del lugar.',
  HISTORIAL_COMPARTIDO: ({ despues }) =>
    `Compartiste tu historial hasta el ${dia(despues.hasta)}.`,
  HISTORIAL_QUITADO: () => 'Dejaste de compartir tu historial.',
  PAGO_EN_LINEA_EMPEZADO: ({ despues }) =>
    `Se empezó un pago de prueba en línea de ${montoEnPesos(despues.valor_centavos)} ${porQue(despues.concepto, despues.periodo)}.`,
  PAGO_EN_LINEA_NO_PASO: ({ despues }) =>
    despues.cancelado
      ? 'Se canceló un pago de prueba en línea.'
      : despues.estado === 'VENCIDO'
        ? 'Se venció un pago de prueba en línea que no se terminó.'
        : 'Un pago de prueba en línea no pasó.',
  PAGO_EN_LINEA_APROBADO: ({ despues }) =>
    `Se aprobó en línea ${unPago(despues)}. No entró plata de verdad.`,
  PAGO_EN_LINEA_POR_ACLARAR: ({ despues }) =>
    `Un pago de prueba en línea de ${montoEnPesos(despues.valor_centavos)} quedó por aclarar.`,
  PAGO_EN_LINEA_DEVUELTO: ({ despues }) =>
    `Se devolvió y se anuló ${elPago(despues)}.`,
};

/** Con el tipo ya emparejado con sus datos por quien escribió el hecho. */
export function textoDeHecho(
  tipo: TipoHecho,
  antes: object | null,
  despues: object | null,
): string {
  const textos: Record<
    string,
    (datos: { antes: never; despues: never }) => string
  > = TEXTO_DE_HECHO;
  return textos[tipo]({ antes: antes as never, despues: despues as never });
}

export function textoPagosATiempo(
  cantidad: number,
  desde: Date,
  hasta: Date,
): string {
  return `${cantidad} meses seguidos pagados a tiempo, de ${mesYAnio(desde)} a ${mesYAnio(hasta)}.`;
}
