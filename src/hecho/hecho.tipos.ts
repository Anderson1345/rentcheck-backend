import {
  CategoriaGasto,
  ConceptoPago,
  EstadoAcuerdoPago,
  EstadoCobroArreglo,
  EstadoContrato,
  EstadoIntentoPago,
  EstadoPago,
  EstadoSolicitudMantenimiento,
  EstadoVisita,
  FranjaVisita,
  MedioPago,
  MetodoReparto,
  ModoServicio,
  Momento,
  MotivoAnulacionFactura,
  MotivoReclamoParte,
  ResolucionReclamo,
  MotivoAnulacionPago,
  MotivoAnulacionPazYSalvo,
  MotivoCierreAnuncio,
  MotivoCierreConversacion,
  MotivoPorAclarar,
  MotivoRechazoPago,
  OrigenContrato,
  PermisoAyudante,
  Prisma,
  PropositoEnlace,
  QuienQuitoAyudante,
  ResolucionDesacuerdo,
  SentidoCobroArreglo,
  RespuestaInquilinoPago,
  RolSolicitante,
  TipoDesacuerdo,
  TipoHecho,
  TipoProrroga,
  TipoSeguimientoArreglo,
  TipoSoporte,
  TipoServicio,
  UrgenciaMantenimiento,
} from '@prisma/client';
import type { DatosFicha } from '../inmueble/ficha/ficha.util';

/** Día calendario `AAAA-MM-DD` (nunca un instante). */
export type Dia = string;

/** `AAAA-MM-DD` de una fecha de día de la base (`@db.Date`, medianoche UTC). */
export function diaDeHecho(fecha: Date): Dia {
  return fecha.toISOString().slice(0, 10);
}

/** Lo que se registra de un pago: valores y fechas, nunca quién ni el archivo. */
export interface PagoEnHecho {
  estado: EstadoPago;
  monto_centavos: number;
  periodo: Dia;
  fecha_reportada: Dia;
  medio: MedioPago | null;
  /** Solo si no paga un mes. */
  concepto?: ConceptoPago;
}

export function pagoEnHecho(pago: {
  estado: EstadoPago;
  monto_centavos: number;
  periodo: Date;
  fecha_reportada: Date;
  medio: MedioPago | null;
  concepto: ConceptoPago;
}): PagoEnHecho {
  return {
    estado: pago.estado,
    monto_centavos: pago.monto_centavos,
    periodo: diaDeHecho(pago.periodo),
    fecha_reportada: diaDeHecho(pago.fecha_reportada),
    medio: pago.medio,
    ...(pago.concepto === 'CANON' ? {} : { concepto: pago.concepto }),
  };
}

/** Términos del contrato que se pueden registrar con su valor (los textos libres solo se nombran en `campos`). */
export interface TerminosEnHecho {
  estado?: EstadoContrato;
  canon_centavos?: number;
  dia_pago?: number;
  deposito_centavos?: number | null;
  fecha_inicio?: Dia;
  fecha_fin?: Dia;
}

/**
 * Los hechos de la ficha llevan la unidad aquí y no en `Hecho.unidad_id`: esa clave foránea impediría eliminar una
 * unidad sin contratos, que hoy se puede.
 */
interface DeUnaUnidad {
  unidad: string;
}

/**
 * Del portal (BK3): ids, como en la ficha, porque una conversación vieja se borra. Van con `contrato_id: null`. Nunca lo
 * que se escribió, ni los horarios, ni quién recibe, ni la dirección.
 */
interface DeUnAnuncio {
  anuncio: string;
}
interface DeUnaConversacion {
  conversacion: string;
}

/** Qué factura: su id, el servicio, el mes `AAAA-MM` y el valor. Nunca los números de cuenta ni de factura. */
interface DeUnaFactura {
  factura: string;
  servicio: TipoServicio;
  mes: string;
  valor_centavos: number;
  vence?: Dia;
}

/** La parte de un contrato en una factura compartida. Nada de los demás. */
type DeUnaParte = Pick<DeUnaFactura, 'factura' | 'servicio' | 'mes'>;

interface CambioDeEstadoContrato {
  antes: { estado: EstadoContrato };
  despues: { estado: EstadoContrato };
}

/** `cuentas_desde`, solo si cambió. */
interface SaldoDeAntesEnHecho {
  saldo_anterior_centavos: number | null;
  cuentas_desde?: Dia;
}

/** De un gasto (BK4 J2), con `contrato_id: null`. En qué se gastó y el motivo los escribe una persona: no van. */
interface DeUnGasto {
  gasto: string;
}
interface GastoEnHecho {
  inmueble: string;
  unidad: string | null;
  categoria: CategoriaGasto;
  valor_centavos: number;
  dia: Dia;
}

/** Por dónde entró quien ayuda (BK4 J3), con `contrato_id: null`. Nunca cómo le dicen ni el código. */
interface DeUnAcceso {
  acceso: string;
}

/** Qué se quería pagar en línea (BK4 J6). Nunca la referencia, el código ni nada del proveedor. */
interface IntentoEnHecho {
  concepto: ConceptoPago;
  /** Solo si es un mes. */
  periodo?: Dia;
  valor_centavos: number;
}

interface CobroEnHecho {
  sentido: SentidoCobroArreglo;
  valor_centavos: number;
}

/**
 * Forma de `antes` y `despues` de cada tipo de hecho. Solo estados, valores en centavos, fechas de día y
 * motivos de catálogo: NUNCA nombres, cédulas, teléfonos, correos, direcciones, textos escritos por personas,
 * códigos, rutas ni URL. Un tipo nuevo no compila hasta que se describe aquí.
 */
interface VisitaEnHecho {
  visita_en: Dia;
  visita_franja: FranjaVisita | null;
}

export interface DatosDeHecho {
  PAGO_REPORTADO: { antes: null; despues: PagoEnHecho };
  PAGO_REEMPLAZADO: {
    antes: { estado: EstadoPago };
    despues: { estado: EstadoPago };
  };
  PAGO_APROBADO: {
    antes: { estado: EstadoPago };
    despues: PagoEnHecho;
  };
  PAGO_NO_APROBADO: {
    antes: { estado: EstadoPago };
    despues: PagoEnHecho & { motivo: MotivoRechazoPago | null };
  };
  CONTRATO_CREADO: {
    antes: null;
    /** Lo opcional, solo en un arriendo que ya existía. */
    despues: Required<TerminosEnHecho> & {
      origen?: OrigenContrato;
      cuentas_desde?: Dia;
      saldo_anterior_centavos?: number | null;
    };
  };
  CONTRATO_VINCULADO: { antes: null; despues: null };
  /** `campos` nombra lo que cambió; los valores solo van para montos, días y estado. */
  CONTRATO_CORREGIDO: {
    antes: TerminosEnHecho;
    despues: TerminosEnHecho & { campos: string[] };
  };
  CONTRATO_ACTIVADO: CambioDeEstadoContrato;
  CONTRATO_VENCIDO: CambioDeEstadoContrato;
  CONTRATO_CANCELADO: CambioDeEstadoContrato;
  CONTRATO_TERMINADO: CambioDeEstadoContrato;
  INCREMENTO_APLICADO: {
    antes: { canon_centavos: number };
    despues: { canon_centavos: number; porcentaje: number; desde: Dia };
  };
  PRORROGA_APLICADA: {
    antes: { fecha_fin: Dia };
    despues: { fecha_fin: Dia; meses: number; tipo: TipoProrroga };
  };
  AVISO_NO_RENOVACION_DADO: { antes: null; despues: { fecha_fin: Dia } };
  AVISO_NO_RENOVACION_CANCELADO: { antes: null; despues: { fecha_fin: Dia } };
  TERMINACION_SOLICITADA: { antes: null; despues: { fecha_efectiva: Dia } };
  TERMINACION_CONFIRMADA: {
    antes: null;
    despues: { fecha_efectiva: Dia | null };
  };
  TERMINACION_CANCELADA: {
    antes: { fecha_efectiva: Dia | null };
    despues: null;
  };
  ARREGLO_PEDIDO: {
    antes: null;
    despues: {
      estado: EstadoSolicitudMantenimiento;
      urgencia: UrgenciaMantenimiento;
    };
  };
  ARREGLO_CAMBIO_ESTADO: {
    antes: { estado: EstadoSolicitudMantenimiento };
    despues: { estado: EstadoSolicitudMantenimiento };
  };
  /** Lo anotó quien arrienda. */
  ARREGLO_ANOTADO: DatosDeHecho['ARREGLO_PEDIDO'];
  ARREGLO_VISITA: {
    antes: VisitaEnHecho | null;
    despues: VisitaEnHecho | null;
  };
  /** Solo qué campos: el valor, el nombre y el teléfono de un tercero no van aquí. */
  ARREGLO_DATOS_CAMBIADOS: { antes: null; despues: { campos: string[] } };
  ARREGLO_SEGUIMIENTO: {
    antes: null;
    despues: { tipo: TipoSeguimientoArreglo };
  };
  ARREGLO_QUEDO_BIEN: { antes: null; despues: null };
  ARREGLO_REABIERTO: {
    antes: { estado: EstadoSolicitudMantenimiento };
    despues: { estado: EstadoSolicitudMantenimiento; con_foto: boolean };
  };
  COBRO_ARREGLO_PROPUESTO: { antes: null; despues: CobroEnHecho };
  COBRO_ARREGLO_RESPONDIDO: {
    antes: { estado: EstadoCobroArreglo };
    despues: CobroEnHecho & { estado: EstadoCobroArreglo };
  };
  COBRO_ARREGLO_RETIRADO: { antes: null; despues: CobroEnHecho };
  /** El valor es lo que se perdonó: lo que faltaba por pagar. */
  COBRO_ARREGLO_PERDONADO: { antes: null; despues: { valor_centavos: number } };
  /** El valor es lo que falta por descontar. */
  DESCUENTO_QUITAR_PEDIDO: { antes: null; despues: { valor_centavos: number } };
  DESCUENTO_QUITAR_RESPONDIDO: {
    antes: null;
    despues: { quitado: boolean; valor_centavos: number };
  };
  /** `cuotas` es cuántas. */
  ACUERDO_PROPUESTO: {
    antes: null;
    despues: { total_centavos: number; cuotas: number };
  };
  ACUERDO_CAMBIO_ESTADO: {
    antes: { estado: EstadoAcuerdoPago };
    despues: { estado: EstadoAcuerdoPago; total_centavos: number };
  };
  ACUERDO_TERMINAR_PEDIDO: { antes: null; despues: null };
  ACUERDO_TERMINAR_NO_ACEPTADO: { antes: null; despues: null };
  /** Se abrió; RentCheck no sabe si se envió ni si contestaron. */
  AVISO_COBRO_ABIERTO: {
    antes: null;
    despues: { medio: 'WHATSAPP' | 'LLAMADA'; mes: string | null };
  };
  SOPORTE_GUARDADO: { antes: null; despues: { tipo: TipoSoporte } };
  SOPORTE_RETIRADO: { antes: null; despues: { tipo: TipoSoporte } };
  EXPEDIENTE_PEDIDO: { antes: null; despues: { formato: 'PDF' | 'ZIP' } };
  ENTREGA_ENVIADA: {
    antes: null;
    despues: { momento: Momento; version: number; fotos: number };
  };
  /** `notas` es cuántas dejó: lo que dicen queda en su fila. */
  ENTREGA_RESPONDIDA: {
    antes: null;
    despues: { momento: Momento; version: number; notas: number };
  };
  FOTO_INVENTARIO_AGREGADA: {
    antes: null;
    /** `desde_ficha` solo si es copia de una foto de la ficha. */
    despues: { momento: Momento; desde_ficha?: true };
  };
  RECIBO_EMITIDO: { antes: null; despues: { numero: number } };
  PAZ_Y_SALVO_EMITIDO: {
    antes: null;
    /** `alcance` solo si es el completo (BK1 F13). */
    despues: { numero: number; fecha_corte: Dia | null; alcance?: 'COMPLETO' };
  };
  /** Lo que escribió quien la pide queda en su fila: aquí no. */
  ANULACION_PAZ_Y_SALVO_PEDIDA: {
    antes: null;
    despues: { numero: number; motivo: MotivoAnulacionPazYSalvo };
  };
  ANULACION_PAZ_Y_SALVO_RETIRADA: { antes: null; despues: { numero: number } };
  ANULACION_PAZ_Y_SALVO_NO_ACEPTADA: {
    antes: null;
    despues: { numero: number };
  };
  PAZ_Y_SALVO_ANULADO: {
    antes: null;
    despues: { numero: number; motivo: MotivoAnulacionPazYSalvo };
  };
  CODIGO_ACCESO_REGENERADO: { antes: null; despues: null };
  PAGO_ANOTADO: { antes: null; despues: PagoEnHecho };
  PAGO_RESPONDIDO: {
    antes: { respuesta: RespuestaInquilinoPago | null };
    despues: { respuesta: RespuestaInquilinoPago };
  };
  PAGO_ANULADO: {
    antes: { estado: EstadoPago };
    despues: PagoEnHecho & { motivo: MotivoAnulacionPago };
  };
  DESACUERDO_ABIERTO: { antes: null; despues: { tipo: TipoDesacuerdo } };
  /** El texto y la foto quedan en la versión: aquí solo si traía foto. */
  DESACUERDO_VERSION_AGREGADA: {
    antes: null;
    despues: { tipo: TipoDesacuerdo; con_foto: boolean };
  };
  DESACUERDO_RESUELTO: {
    antes: { tipo: TipoDesacuerdo };
    despues: { resolucion: ResolucionDesacuerdo };
  };
  SALDO_ANTERIOR_CORREGIDO: {
    antes: SaldoDeAntesEnHecho;
    despues: SaldoDeAntesEnHecho;
  };
  CONTRATO_APORTADO: { antes: null; despues: { version: number } };
  /** Nunca el código ni la dirección. */
  ENLACE_CREADO: {
    antes: null;
    despues: { proposito: PropositoEnlace; vence: Dia };
  };
  ENLACE_ANULADO: { antes: { proposito: PropositoEnlace }; despues: null };
  CUENTA_CERRADA: { antes: null; despues: null };
  /** Solo los datos que cambiaron. */
  FICHA_CAMBIADA: {
    antes: Partial<DatosFicha>;
    despues: DeUnaUnidad & Partial<DatosFicha>;
  };
  /** El nombre del espacio lo escribe una persona: no va. */
  FOTO_FICHA_AGREGADA: { antes: null; despues: DeUnaUnidad };
  FOTO_FICHA_CAMBIADA: {
    antes: null;
    despues: DeUnaUnidad & {
      campos: ('espacio' | 'visible' | 'orden' | 'mostrar_habitada')[];
    };
  };
  FOTO_FICHA_RETIRADA: { antes: null; despues: DeUnaUnidad };
  /** `desde` es un mes `AAAA-MM`. */
  SERVICIO_CONFIGURADO: {
    antes: { modo: ModoServicio } | null;
    despues: DeUnaUnidad & {
      servicio: TipoServicio;
      modo: ModoServicio;
      desde: string;
    };
  };
  FACTURA_SUBIDA: {
    antes: null;
    despues: DeUnaFactura & { compartida: boolean };
  };
  /** El pago a la empresa. */
  FACTURA_PAGO_ANOTADO: {
    antes: null;
    despues: DeUnaFactura & { con_comprobante: boolean };
  };
  FACTURA_PAGO_CONFIRMADO: {
    antes: null;
    despues: DeUnaFactura & { con_comprobante: boolean };
  };
  FACTURA_ANULADA: {
    antes: null;
    despues: DeUnaFactura & { motivo: MotivoAnulacionFactura };
  };
  FACTURA_VALOR_CORREGIDO: {
    antes: { valor_centavos: number };
    despues: DeUnaParte & { valor_centavos: number };
  };
  /** `peso` es el de este contrato, como se guarda. */
  REGLA_REPARTO_CAMBIADA: {
    antes: null;
    despues: {
      servicio: TipoServicio;
      metodo: MetodoReparto;
      desde: string;
      peso?: number;
    };
  };
  PARTE_ENVIADA: {
    antes: { valor_centavos: number } | null;
    despues: DeUnaParte & { version: number; valor_centavos: number };
  };
  PARTE_DADA: {
    antes: null;
    despues: DeUnaParte & { valor_centavos: number };
  };
  PARTE_RECIBIDA: {
    antes: null;
    despues: DeUnaParte & { valor_centavos: number };
  };
  PARTE_NO_RECIBIDA: {
    antes: null;
    despues: DeUnaParte & { valor_centavos: number };
  };
  PARTE_RECLAMADA: {
    antes: null;
    despues: DeUnaParte & { motivo: MotivoReclamoParte };
  };
  RECLAMO_RESUELTO: {
    antes: null;
    despues: DeUnaParte & { resolucion: ResolucionReclamo };
  };
  /** El mes `AAAA-MM` y la huella SHA-256 del resumen que vio. */
  CIERRE_ACEPTADO: { antes: null; despues: { mes: string; huella: string } };
  ANUNCIO_PUBLICADO: { antes: null; despues: DeUnAnuncio & DeUnaUnidad };
  /** Solo qué campos: el texto lo escribe una persona. */
  ANUNCIO_CAMBIADO: {
    antes: null;
    despues: DeUnAnuncio & { campos: ('titulo' | 'descripcion')[] };
  };
  ANUNCIO_PAUSADO: { antes: null; despues: DeUnAnuncio };
  ANUNCIO_ACTIVADO: { antes: null; despues: DeUnAnuncio };
  /** «Sigue libre». */
  ANUNCIO_CONFIRMADO: { antes: null; despues: DeUnAnuncio };
  /** Por reportes. Nunca cuáles ni de quién. */
  ANUNCIO_OCULTO: { antes: null; despues: DeUnAnuncio };
  ANUNCIO_REVISADO: {
    antes: null;
    despues: DeUnAnuncio & { resultado: 'VUELVE' | 'SE_CIERRA' };
  };
  ANUNCIO_CERRADO: {
    antes: null;
    despues: DeUnAnuncio & { motivo: MotivoCierreAnuncio };
  };
  CONVERSACION_ABIERTA: { antes: null; despues: DeUnaConversacion };
  CONVERSACION_CERRADA: {
    antes: null;
    despues: DeUnaConversacion & { motivo: MotivoCierreConversacion };
  };
  WHATSAPP_COMPARTIDO: { antes: null; despues: DeUnaConversacion };
  /** `horarios` es cuántos. */
  VISITA_PROPUESTA: {
    antes: null;
    despues: DeUnaConversacion & { horarios: number };
  };
  VISITA_CAMBIO_ESTADO: {
    antes: { estado: EstadoVisita };
    despues: DeUnaConversacion & { estado: EstadoVisita };
  };
  GASTO_ANOTADO: {
    antes: null;
    despues: DeUnGasto & GastoEnHecho & { con_archivo: boolean };
  };
  /** Solo lo que cambió; `campos` nombra también los textos. */
  GASTO_CORREGIDO: {
    antes: Partial<GastoEnHecho>;
    despues: DeUnGasto &
      Partial<GastoEnHecho> & {
        campos: (keyof GastoEnHecho | 'en_que' | 'archivo')[];
      };
  };
  GASTO_ANULADO: {
    antes: null;
    despues: DeUnGasto & { valor_centavos: number };
  };
  AYUDANTE_INVITADO: {
    antes: null;
    despues: DeUnAcceso & { permisos: PermisoAyudante[] };
  };
  /** Su actor es la cuenta de quien ayuda; el dueño va en `arrendador_id`. */
  AYUDANTE_ACEPTADO: {
    antes: null;
    despues: DeUnAcceso & { permisos: PermisoAyudante[] };
  };
  AYUDANTE_QUITADO: {
    antes: null;
    despues: DeUnAcceso & { por: QuienQuitoAyudante };
  };
  /** Sin nada de lo que dice. Hasta que salen las dos, solo lo puede ver quien lo hizo. */
  OPINION_ENVIADA: { antes: null; despues: null };
  OPINION_CAMBIADA: { antes: null; despues: null };
  OPINION_RETIRADA: { antes: null; despues: null };
  /** Quien arrienda respondió la del lugar. */
  OPINION_RESPONDIDA: { antes: null; despues: null };
  /** Con `contrato_id: null`. `arriendos` es cuántos. */
  HISTORIAL_COMPARTIDO: {
    antes: null;
    despues: DeUnaConversacion & { hasta: Dia; arriendos: number };
  };
  HISTORIAL_QUITADO: { antes: null; despues: DeUnaConversacion };
  PAGO_EN_LINEA_EMPEZADO: { antes: null; despues: IntentoEnHecho };
  PAGO_EN_LINEA_NO_PASO: {
    antes: null;
    despues: IntentoEnHecho & {
      estado: Extract<EstadoIntentoPago, 'RECHAZADO' | 'VENCIDO'>;
      /** Solo si lo canceló quien lo empezó. */
      cancelado?: true;
    };
  };
  PAGO_EN_LINEA_APROBADO: { antes: null; despues: PagoEnHecho };
  PAGO_EN_LINEA_POR_ACLARAR: {
    antes: null;
    despues: IntentoEnHecho & { motivo: MotivoPorAclarar };
  };
  /** El proveedor lo devolvió y el pago quedó anulado. */
  PAGO_EN_LINEA_DEVUELTO: {
    antes: { estado: EstadoPago };
    despues: PagoEnHecho;
  };
}

// Falla al compilar si el enum de la base tiene un tipo sin describir, o al revés.
type SinDescribir = Exclude<TipoHecho, keyof DatosDeHecho>;
type SinEnum = Exclude<keyof DatosDeHecho, TipoHecho>;
const TODOS_DESCRITOS: [SinDescribir, SinEnum] extends [never, never]
  ? true
  : never = true;
void TODOS_DESCRITOS;

/**
 * ¿Lo ve también el inquilino en la historia de su contrato? `false` es lo que solo le importa al arrendador.
 * Obliga a decidirlo para cada tipo nuevo.
 */
export const VISIBLE_PARA_INQUILINO: Record<TipoHecho, boolean> = {
  PAGO_REPORTADO: true,
  PAGO_REEMPLAZADO: true,
  PAGO_APROBADO: true,
  PAGO_NO_APROBADO: true,
  CONTRATO_CREADO: true,
  CONTRATO_VINCULADO: true,
  // Las correcciones son del borrador: solo se pueden hacer antes de que el inquilino vincule el contrato.
  CONTRATO_CORREGIDO: false,
  CONTRATO_ACTIVADO: true,
  CONTRATO_VENCIDO: true,
  CONTRATO_CANCELADO: true,
  CONTRATO_TERMINADO: true,
  INCREMENTO_APLICADO: true,
  PRORROGA_APLICADA: true,
  AVISO_NO_RENOVACION_DADO: true,
  AVISO_NO_RENOVACION_CANCELADO: true,
  TERMINACION_SOLICITADA: true,
  TERMINACION_CONFIRMADA: true,
  TERMINACION_CANCELADA: true,
  ARREGLO_PEDIDO: true,
  ARREGLO_CAMBIO_ESTADO: true,
  ARREGLO_ANOTADO: true,
  ARREGLO_VISITA: true,
  ARREGLO_DATOS_CAMBIADOS: false,
  ARREGLO_SEGUIMIENTO: true,
  ARREGLO_QUEDO_BIEN: true,
  ARREGLO_REABIERTO: true,
  COBRO_ARREGLO_PROPUESTO: true,
  COBRO_ARREGLO_RESPONDIDO: true,
  COBRO_ARREGLO_RETIRADO: true,
  COBRO_ARREGLO_PERDONADO: true,
  DESCUENTO_QUITAR_PEDIDO: true,
  DESCUENTO_QUITAR_RESPONDIDO: true,
  ACUERDO_PROPUESTO: true,
  ACUERDO_CAMBIO_ESTADO: true,
  ACUERDO_TERMINAR_PEDIDO: true,
  ACUERDO_TERMINAR_NO_ACEPTADO: true,
  AVISO_COBRO_ABIERTO: true,
  SOPORTE_GUARDADO: true,
  SOPORTE_RETIRADO: true,
  EXPEDIENTE_PEDIDO: true,
  ENTREGA_ENVIADA: true,
  ENTREGA_RESPONDIDA: true,
  FOTO_INVENTARIO_AGREGADA: true,
  RECIBO_EMITIDO: true,
  PAZ_Y_SALVO_EMITIDO: true,
  CODIGO_ACCESO_REGENERADO: false,
  PAGO_ANOTADO: true,
  PAGO_RESPONDIDO: true,
  PAGO_ANULADO: true,
  DESACUERDO_ABIERTO: true,
  DESACUERDO_VERSION_AGREGADA: true,
  DESACUERDO_RESUELTO: true,
  SALDO_ANTERIOR_CORREGIDO: true,
  CONTRATO_APORTADO: true,
  // Quien tiene cuenta ve que alguien pudo responder por enlace.
  ENLACE_CREADO: true,
  ENLACE_ANULADO: true,
  CUENTA_CERRADA: true,
  FICHA_CAMBIADA: false,
  FOTO_FICHA_AGREGADA: false,
  FOTO_FICHA_CAMBIADA: false,
  FOTO_FICHA_RETIRADA: false,
  SERVICIO_CONFIGURADO: true,
  FACTURA_SUBIDA: true,
  FACTURA_PAGO_ANOTADO: true,
  FACTURA_PAGO_CONFIRMADO: true,
  FACTURA_ANULADA: true,
  FACTURA_VALOR_CORREGIDO: false,
  REGLA_REPARTO_CAMBIADA: true,
  PARTE_ENVIADA: true,
  PARTE_DADA: true,
  PARTE_RECIBIDA: true,
  PARTE_NO_RECIBIDA: true,
  PARTE_RECLAMADA: true,
  RECLAMO_RESUELTO: true,
  CIERRE_ACEPTADO: true,
  ANULACION_PAZ_Y_SALVO_PEDIDA: true,
  ANULACION_PAZ_Y_SALVO_RETIRADA: true,
  ANULACION_PAZ_Y_SALVO_NO_ACEPTADA: true,
  PAZ_Y_SALVO_ANULADO: true,
  // Lo del portal pasa antes del contrato: no es parte de su historia.
  ANUNCIO_PUBLICADO: false,
  ANUNCIO_CAMBIADO: false,
  ANUNCIO_PAUSADO: false,
  ANUNCIO_ACTIVADO: false,
  ANUNCIO_CONFIRMADO: false,
  ANUNCIO_OCULTO: false,
  ANUNCIO_REVISADO: false,
  ANUNCIO_CERRADO: false,
  CONVERSACION_ABIERTA: false,
  CONVERSACION_CERRADA: false,
  WHATSAPP_COMPARTIDO: false,
  VISITA_PROPUESTA: false,
  VISITA_CAMBIO_ESTADO: false,
  // Lo que gasta y quién le ayuda a quien arrienda es suyo.
  GASTO_ANOTADO: false,
  GASTO_CORREGIDO: false,
  GASTO_ANULADO: false,
  AYUDANTE_INVITADO: false,
  AYUDANTE_ACEPTADO: false,
  AYUDANTE_QUITADO: false,
  // Cada quien ve los suyos: `SOLO_DE_QUIEN_LO_HIZO`.
  OPINION_ENVIADA: true,
  OPINION_CAMBIADA: true,
  OPINION_RETIRADA: true,
  OPINION_RESPONDIDA: true,
  HISTORIAL_COMPARTIDO: true,
  HISTORIAL_QUITADO: true,
  PAGO_EN_LINEA_EMPEZADO: true,
  PAGO_EN_LINEA_NO_PASO: true,
  PAGO_EN_LINEA_APROBADO: true,
  PAGO_EN_LINEA_POR_ACLARAR: true,
  PAGO_EN_LINEA_DEVUELTO: true,
};

export const TIPOS_VISIBLES_PARA_INQUILINO: TipoHecho[] = Object.values(
  TipoHecho,
).filter((tipo) => VISIBLE_PARA_INQUILINO[tipo]);

/**
 * Solo los ve quien los hizo. De una opinión, porque antes de que salgan nadie puede saber si la otra parte ya opinó; del
 * historial, porque es de quien lo comparte (R24).
 */
export const SOLO_DE_QUIEN_LO_HIZO: readonly TipoHecho[] = [
  TipoHecho.EXPEDIENTE_PEDIDO,
  TipoHecho.OPINION_ENVIADA,
  TipoHecho.OPINION_CAMBIADA,
  TipoHecho.OPINION_RETIRADA,
  TipoHecho.HISTORIAL_COMPARTIDO,
  TipoHecho.HISTORIAL_QUITADO,
];

/** Todo lector de hechos lo agrega a su filtro. */
export const soloLoQueVe = (rol: RolSolicitante): Prisma.HechoWhereInput => ({
  NOT: { tipo: { in: [...SOLO_DE_QUIEN_LO_HIZO] }, actor: { not: rol } },
  ...(rol === RolSolicitante.INQUILINO
    ? { tipo: { in: TIPOS_VISIBLES_PARA_INQUILINO } }
    : {}),
});
