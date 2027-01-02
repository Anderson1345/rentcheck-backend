import type {
  ConceptoPago,
  EstadoPago,
  MedioPago,
  RespuestaInquilinoPago,
} from '@prisma/client';
import { MAXIMO_TEXTO_VERSION } from '../pago/desacuerdo/dto';
import {
  fechaLarga,
  fechaLargaBogota,
  loQueCubre,
  medioEnTexto,
  montoEnPesos,
} from '../recibo/formato-recibo';
import {
  avisoDePruebaHtml,
  ESTILO_DE_PRUEBA,
  NO_ENTRO_PLATA,
  PAGO_DE_PRUEBA,
} from '../recibo/marca-de-prueba';
import { documento, escaparHtml } from '../recibo/verificacion-html';

/** Lo que la página necesita. Los nombres llegan completos y aquí sale solo el primero. */
export interface DatosDePagina {
  codigo: string;
  pago: {
    estado: EstadoPago;
    monto_centavos: number;
    periodo: Date;
    concepto: ConceptoPago;
    fecha_reportada: Date;
    medio: MedioPago | null;
    recibido_por: string | null;
  };
  arrendador: string;
  inquilino: string;
  con_pdf: boolean;
  admite_respuesta: boolean;
  respondido: {
    respuesta: RespuestaInquilinoPago;
    en: Date;
    desde_enlace: boolean;
  } | null;
}

/** Lo que la persona escribió y no se pudo guardar. */
export interface Correccion {
  mensaje: string;
  texto: string;
}

/** También los usa la invitación de «Mi arriendo». */
export const ESTILOS_FORMULARIO = `
form{margin-top:24px;border-top:1px solid #e5e7eb;padding-top:16px}
label{display:block;font-size:14px;margin-bottom:6px}
textarea{box-sizing:border-box;width:100%;min-height:88px;padding:10px;border:1px solid #9ca3af;border-radius:10px;font:inherit}
button,.boton{display:block;box-sizing:border-box;width:100%;margin-top:12px;padding:14px;border:1px solid #166534;border-radius:10px;background:#166534;color:#fff;font:inherit;font-weight:700;text-align:center;text-decoration:none;cursor:pointer}
.claro{background:#fff;color:#111827;border-color:#6b7280}
.error{color:#991b1b;font-weight:600}
`.trim();

const RESPUESTA: Record<RespuestaInquilinoPago, string> = {
  CONFIRMO: 'Está bien',
  NO_FUE_ASI: 'No fue así',
};

/** La primera palabra, y solo si es un nombre: en «quién recibió» se puede escribir cualquier cosa. */
export function primerNombre(completo: string | null): string | null {
  const palabra = completo?.trim().split(/\s+/)[0] ?? '';
  return /^[\p{L}\p{M}'’.-]+$/u.test(palabra) ? palabra : null;
}

function horaBogota(instante: Date): string {
  return instante.toLocaleTimeString('es-CO', {
    timeZone: 'America/Bogota',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function fila(nombre: string, valor: string | null): string {
  return valor
    ? `<dt>${escaparHtml(nombre)}</dt><dd>${escaparHtml(valor)}</dd>\n`
    : '';
}

function formulario(codigo: string, correccion?: Correccion): string {
  return `<form method="post" action="/e/${escaparHtml(codigo)}">
<h2>¿Este pago está bien?</h2>
${correccion ? `<p class="error" role="alert">${escaparHtml(correccion.mensaje)}</p>` : ''}
<label for="texto">Si no fue así, cuenta qué pasó (opcional)</label>
<textarea id="texto" name="texto" maxlength="${MAXIMO_TEXTO_VERSION}">${escaparHtml(correccion?.texto ?? '')}</textarea>
<button name="respuesta" value="ESTA_BIEN">Está bien</button>
<button class="claro" name="respuesta" value="NO_FUE_ASI">No fue así</button>
<p class="nota">Tu respuesta queda guardada con la fecha. Solo se puede responder una vez.</p>
</form>`;
}

/** Vencido, anulado, para otra cosa o inventado: siempre esta página. */
export function paginaEnlaceNoDisponible(): string {
  return documento(
    'Este enlace no está disponible',
    `<h1>Este enlace no está disponible</h1>
<p>Puede que haya vencido o que la dirección esté incompleta. Pide uno nuevo a quien te lo envió.</p>`,
  );
}

export function paginaPdfNoDisponible(): string {
  return documento(
    'No se pudo descargar',
    `<h1>No se pudo descargar el recibo</h1>
<p>Vuelve a intentarlo en unos minutos.</p>`,
  );
}

/**
 * El recibo que abre un enlace privado (BK1 F4), con el formulario si se puede responder. Nunca apellidos, cédulas,
 * direcciones, teléfonos, correos, ids ni rutas.
 */
export function paginaEnlace(
  { codigo, pago, arrendador, inquilino, ...datos }: DatosDePagina,
  correccion?: Correccion,
): string {
  const anulado = pago.estado !== 'APROBADO';
  // Todo lo que se paga en línea es de prueba (BK4 J6).
  const dePrueba = pago.medio === 'EN_LINEA';
  const titulo = dePrueba
    ? 'Recibo de un pago de prueba'
    : 'Recibo de pago del arriendo';
  const quienRecibio = primerNombre(
    pago.recibido_por === null ? arrendador : pago.recibido_por,
  );
  const partes = [
    dePrueba ? avisoDePruebaHtml(PAGO_DE_PRUEBA, NO_ENTRO_PLATA) : '',
    `<h1>${titulo}</h1>`,
    anulado
      ? '<p class="estado anulado">Anulado</p>\n<p>Este pago se anuló y el recibo ya no vale.</p>'
      : '',
    `<dl>
${fila('Valor', montoEnPesos(pago.monto_centavos))}${fila('Qué cubre', loQueCubre(pago))}${fila('Fecha del pago', fechaLarga(pago.fecha_reportada))}${fila('Medio', pago.medio && medioEnTexto(pago.medio))}${dePrueba ? '' : fila('Quién recibió', quienRecibio)}${fila('Quién paga el arriendo', primerNombre(inquilino))}${fila('Quién arrienda', primerNombre(arrendador))}</dl>`,
    datos.con_pdf
      ? `<a class="boton claro" href="/e/${escaparHtml(codigo)}/recibo.pdf">Descargar el recibo (PDF)</a>
<p class="nota">El PDF trae nombres y la dirección. No lo reenvíes a otras personas.</p>`
      : '',
    datos.respondido
      ? `<p><strong>${datos.respondido.desde_enlace ? 'Se respondió desde el enlace' : 'Se respondió desde la cuenta de RentCheck'}: «${RESPUESTA[datos.respondido.respuesta]}»</strong></p>
<p class="nota">${escaparHtml(`${fechaLargaBogota(datos.respondido.en)}, ${horaBogota(datos.respondido.en)}`)}</p>`
      : '',
    datos.admite_respuesta ? formulario(codigo, correccion) : '',
  ];
  return documento(
    titulo,
    partes.filter(Boolean).join('\n'),
    dePrueba ? ESTILOS_FORMULARIO + ESTILO_DE_PRUEBA : ESTILOS_FORMULARIO,
  );
}
