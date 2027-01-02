import type { ConceptoPago } from '@prisma/client';
import { ESTILOS_FORMULARIO } from '../enlace/enlace-html';
import { loQueCubre, montoEnPesos } from '../recibo/formato-recibo';
import { documento, escaparHtml } from '../recibo/verificacion-html';

const TITULO = 'Pago de prueba. No mueve plata';
const ESTILOS = `${ESTILOS_FORMULARIO}
.prueba{margin:-24px -24px 20px;padding:20px 24px;border-radius:16px 16px 0 0;background:#991b1b;color:#fff;font-size:28px;line-height:1.2}`;

export interface PagoDeLaPagina {
  referencia: string;
  codigo: string;
  concepto: ConceptoPago;
  periodo: Date;
  valor_centavos: number;
}

/** Sin nombres, direcciones ni nada de quién paga. */
export function paginaDePrueba(pago: PagoDeLaPagina, error?: string): string {
  return documento(
    TITULO,
    `<h1 class="prueba">${TITULO}</h1>
<p>Esta página es una demostración. Aquí no se cobra nada y no te vamos a pedir datos de tarjetas ni de bancos.</p>
<dl>
<dt>Qué se paga</dt><dd>${escaparHtml(loQueCubre(pago))}</dd>
<dt>Valor de la prueba</dt><dd>${escaparHtml(montoEnPesos(pago.valor_centavos))}</dd>
</dl>
<form method="post" action="/pago-de-prueba/${escaparHtml(pago.referencia)}">
<h2>¿Cómo quieres que termine?</h2>
${error ? `<p class="error" role="alert">${escaparHtml(error)}</p>` : ''}
<input type="hidden" name="codigo" value="${escaparHtml(pago.codigo)}">
<button name="resultado" value="APROBADO">Que se apruebe</button>
<button class="claro" name="resultado" value="RECHAZADO">Que no pase</button>
</form>`,
    ESTILOS,
  );
}

/** Vencida, usada, cancelada o inventada: siempre esta. */
export function paginaNoDisponible(): string {
  return documento(
    'Esta página no está disponible',
    `<h1>Esta página no está disponible</h1>
<p>Puede que el pago de prueba ya haya terminado o que la dirección esté incompleta. Vuelve a la app para ver cómo va.</p>`,
  );
}

/** A donde se llega al terminar. No dice cómo terminó: eso se ve en la app. */
export function paginaDeRegreso(): string {
  return documento(
    TITULO,
    `<h1 class="prueba">${TITULO}</h1>
<p>Listo. Vuelve a la app para ver cómo quedó.</p>`,
    ESTILOS,
  );
}
