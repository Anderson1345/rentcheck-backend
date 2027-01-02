import type { ConceptoPago } from '@prisma/client';
import type { GruposPazYSalvoDto } from './completo/completo.dto';
import { fechaLarga, loQueCubre, montoEnPesos } from './formato-recibo';
import {
  avisoDePruebaHtml,
  CON_PAGOS_DE_PRUEBA,
  ESTILO_DE_PRUEBA,
  NO_ENTRO_PLATA,
  PAGO_DE_PRUEBA,
  PARTE_ES_DE_PRUEBA,
} from './marca-de-prueba';

/** Lo único que la página pública puede mostrar de un recibo: nada personal. */
export interface ResultadoVerificacion {
  anulado: boolean;
  /** "R-000123". */
  etiqueta: string;
  /** Día en que el inquilino reportó el pago. */
  fecha_pago: Date;
  monto_centavos: number;
  /** Primer día del mes que cubre el pago. */
  periodo: Date;
  concepto: ConceptoPago;
  /** SHA-256 del PDF emitido, en hexadecimal. */
  hash_sha256: string;
  /** Se pagó en línea de prueba. */
  es_de_prueba?: boolean;
}

const REEMPLAZOS_HTML: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapa todo valor que se escribe en el HTML. */
export function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => REEMPLAZOS_HTML[c]);
}

const ESTILOS = `
body{margin:0;padding:24px 16px;background:#f3f4f6;color:#111827;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 1px 3px rgba(0,0,0,.12)}
.marca{font-size:13px;color:#6b7280;margin:0 0 12px}
h1{font-size:22px;margin:0 0 4px}
.estado{display:inline-block;margin:8px 0 16px;padding:4px 12px;border-radius:999px;font-weight:700;font-size:14px}
.ok{background:#dcfce7;color:#166534}
.anulado{background:#fee2e2;color:#991b1b}
.sin{background:#e5e7eb;color:#374151}
dl{margin:0}
dt{font-size:13px;color:#6b7280;margin-top:12px}
dd{margin:0;font-weight:600;word-break:break-all}
.nota{font-size:13px;color:#6b7280;margin-top:20px}
`.trim();

/**
 * Cabeceras de las páginas públicas: sin caché, sin indexar, sin referente, sin scripts ni recursos externos (solo
 * estilos en línea) y sin poder incrustarse en otro sitio. Solo una página con formulario lo puede enviar, y a sí misma.
 * `imagenesDe` son los orígenes de donde esa página, y ninguna otra, puede cargar imágenes.
 */
export function cabecerasPublicas(
  conFormulario = false,
  imagenesDe: readonly string[] = [],
) {
  const imagenes =
    imagenesDe.length > 0 ? ` img-src ${imagenesDe.join(' ')};` : '';
  return {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline';${imagenes} base-uri 'none'; form-action ${conFormulario ? "'self'" : "'none'"}; frame-ancestors 'none'`,
  };
}

/** La página pública completa. `estilos` se agrega a los de siempre y `cabeza`, HTML ya escapado, va en `<head>`. */
export function documento(
  titulo: string,
  cuerpo: string,
  estilos = '',
  cabeza = '',
): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escaparHtml(titulo)}</title>${cabeza}
<style>${ESTILOS}${estilos}</style>
</head>
<body>
<main>
<p class="marca">RentCheck</p>
${cuerpo}
</main>
</body>
</html>
`;
}

/**
 * Página pública de verificación de un recibo. Con `null` (código inválido o inexistente) dice solo
 * "No encontrado": la misma página para ambos casos, sin eco de lo que se pidió. Con un resultado
 * muestra el estado, el número, la fecha del pago, el monto, el período y la huella SHA-256; nunca
 * nombres, cédula, teléfono, dirección, ids ni rutas.
 */
export function paginaVerificacion(
  resultado: ResultadoVerificacion | null,
): string {
  if (resultado === null) {
    return documento(
      'No encontrado',
      `<h1>No encontrado</h1>
<p class="estado sin">No encontrado</p>
<p>No encontramos un recibo con ese código. Revisa que el enlace o el código QR estén completos.</p>`,
    );
  }
  const estado = resultado.anulado
    ? '<p class="estado anulado">Anulado</p>'
    : resultado.es_de_prueba
      ? '<p class="estado anulado">Pago de prueba</p>'
      : '<p class="estado ok">Auténtico</p>';
  const titulo = resultado.es_de_prueba
    ? `Recibo de un pago de prueba${resultado.anulado ? ', anulado' : ''}`
    : resultado.anulado
      ? 'Recibo anulado'
      : 'Recibo auténtico';
  const aviso = resultado.anulado
    ? 'Este recibo fue emitido por RentCheck pero ya no es válido: el pago fue anulado.'
    : 'Este recibo fue emitido por RentCheck.';
  const prueba = resultado.es_de_prueba
    ? `${avisoDePruebaHtml(PAGO_DE_PRUEBA, NO_ENTRO_PLATA)}
`
    : '';
  return documento(
    titulo,
    `${prueba}<h1>${escaparHtml(titulo)}</h1>
${estado}
<p>${escaparHtml(aviso)}</p>
<dl>
<dt>Número de recibo</dt><dd>${escaparHtml(resultado.etiqueta)}</dd>
<dt>Fecha del pago</dt><dd>${escaparHtml(fechaLarga(resultado.fecha_pago))}</dd>
<dt>${resultado.es_de_prueba ? 'Valor de la prueba (no se recibió)' : 'Monto'}</dt><dd>${escaparHtml(montoEnPesos(resultado.monto_centavos))}</dd>
<dt>Período que cubre</dt><dd>${escaparHtml(loQueCubre(resultado))}</dd>
<dt>Huella SHA-256 del PDF</dt><dd>${escaparHtml(resultado.hash_sha256)}</dd>
</dl>
<p class="nota">Este código prueba que RentCheck emitió el recibo y que no se ha cambiado. No prueba que la plata haya cambiado de manos.</p>
<p class="nota">Para comprobar tu archivo, calcula su huella SHA-256 y compárala con la de arriba: deben ser idénticas.</p>`,
    resultado.es_de_prueba ? ESTILO_DE_PRUEBA : '',
  );
}

/** Lo único que la página pública puede mostrar de un paz y salvo: nada personal ni de dinero. */
export interface ResultadoVerificacionPazYSalvo {
  anulado: boolean;
  /** "PS-000045". */
  etiqueta: string;
  /** Día hasta el que se certificó (el de la emisión, en Bogotá). */
  fecha_corte: Date;
  /** SHA-256 del PDF emitido, en hexadecimal. */
  hash_sha256: string;
  /** Solo en el completo. */
  grupos?: GruposPazYSalvoDto | null;
  /** Algo de lo que da por pagado se pagó con pagos de prueba. */
  con_pagos_de_prueba?: boolean;
}

/** Los tres grupos, siempre separados. De lo que escribió quien arrienda solo se dice que está en el documento. */
function htmlDeGrupos({
  con_respaldo,
  dice_arrendador,
  sin_comprobar,
}: GruposPazYSalvoDto): string {
  const lista = (renglones: { texto: string }[]) =>
    renglones.length === 0
      ? '<p>Nada.</p>'
      : `<ul>${renglones.map((r) => `<li>${escaparHtml(r.texto)}</li>`).join('')}</ul>`;
  return `<h2>Con respaldo en RentCheck</h2>
${lista(con_respaldo)}
<h2>Lo dice quien arrienda</h2>
<p>Cómo recibió el lugar está escrito en el documento. RentCheck no lo comprobó. Llaves devueltas: ${dice_arrendador?.llaves_devueltas ? 'sí' : 'no'}.</p>
<h2>Sin comprobar</h2>
<p>El documento no dice si esto está pago o no.</p>
${lista(sin_comprobar)}`;
}

/**
 * Página pública de verificación de un paz y salvo. Con `null` (código inválido, inexistente o de otro
 * tipo de documento) dice solo "No encontrado". Con un resultado muestra el estado, el número, la fecha de
 * corte y la huella SHA-256; nunca nombres, dirección, montos, ids ni rutas.
 */
export function paginaVerificacionPazYSalvo(
  resultado: ResultadoVerificacionPazYSalvo | null,
): string {
  if (resultado === null) {
    return documento(
      'No encontrado',
      `<h1>No encontrado</h1>
<p class="estado sin">No encontrado</p>
<p>No encontramos un paz y salvo con ese código. Revisa que el enlace o el código QR estén completos.</p>`,
    );
  }
  const estado = resultado.anulado
    ? '<p class="estado anulado">Anulado</p>'
    : resultado.con_pagos_de_prueba
      ? '<p class="estado anulado">Con pagos de prueba</p>'
      : '<p class="estado ok">Auténtico</p>';
  const titulo = resultado.con_pagos_de_prueba
    ? `Paz y salvo con pagos de prueba${resultado.anulado ? ', anulado' : ''}`
    : resultado.anulado
      ? 'Paz y salvo anulado'
      : 'Paz y salvo auténtico';
  const prueba = resultado.con_pagos_de_prueba
    ? `${avisoDePruebaHtml(CON_PAGOS_DE_PRUEBA, PARTE_ES_DE_PRUEBA)}
`
    : '';
  const aviso = resultado.anulado
    ? 'Este paz y salvo fue emitido por RentCheck pero ya no es válido.'
    : resultado.grupos
      ? 'Este paz y salvo del arriendo fue emitido por RentCheck.'
      : 'Este paz y salvo de cánones de arrendamiento fue emitido por RentCheck.';
  return documento(
    titulo,
    `${prueba}<h1>${escaparHtml(titulo)}</h1>
${estado}
<p>${escaparHtml(aviso)}</p>
<dl>
<dt>Número de documento</dt><dd>${escaparHtml(resultado.etiqueta)}</dd>
<dt>Fecha de corte</dt><dd>${escaparHtml(fechaLarga(resultado.fecha_corte))}</dd>
<dt>Huella SHA-256 del PDF</dt><dd>${escaparHtml(resultado.hash_sha256)}</dd>
</dl>
${
  resultado.grupos
    ? `${htmlDeGrupos(resultado.grupos)}
`
    : ''
}<p class="nota">Para comprobar tu archivo, calcula su huella SHA-256 y compárala con la de arriba: deben ser idénticas.</p>`,
    resultado.con_pagos_de_prueba ? ESTILO_DE_PRUEBA : '',
  );
}
