import type { MedioPago } from '@prisma/client';
import { ESTILOS_FORMULARIO } from '../enlace/enlace-html';
import {
  fechaLarga,
  fechaLargaBogota,
  medioEnTexto,
  mesYAnio,
  montoEnPesos,
} from '../recibo/formato-recibo';
import { documento, escaparHtml } from '../recibo/verificacion-html';

/** Una casilla por pago, cada una con su nombre: una lista repetida la recorta quien lee el formulario. */
export const PREFIJO_CASILLA = 'p_';

export interface PagoEnPagina {
  /** Sirve solo dentro de esta página: nunca es el id. */
  casilla: string;
  mes: Date;
  valor_centavos: number;
  fecha: Date;
  medio: MedioPago;
  marcado: boolean;
}

export interface DatosDeInvitacion {
  codigo: string;
  /** Solo el primer nombre. */
  inquilino: string;
  lugar: string;
  pagos: PagoEnPagina[];
  /** Cuántas compartió. null si no las compartió. */
  fotos: number | null;
  danos: number | null;
  respondida_en: Date | null;
}

const ESTILOS = `${ESTILOS_FORMULARIO}
ul{list-style:none;margin:16px 0;padding:0}
li{border:1px solid #e5e7eb;border-radius:10px;padding:12px;margin-bottom:8px}
li label{display:flex;gap:12px;align-items:flex-start;margin:0;font-size:16px}
input[type=checkbox]{width:22px;height:22px;margin:2px 0 0;flex:none}
.dato{display:block;font-size:14px;color:#4b5563}
`;

const pago = (p: PagoEnPagina, conCasilla: boolean) => {
  const texto = `<span><strong>${escaparHtml(`${mesYAnio(p.mes)}: ${montoEnPesos(p.valor_centavos)}`)}</strong>
<span class="dato">${escaparHtml(`${fechaLarga(p.fecha)}, ${medioEnTexto(p.medio).toLowerCase()}`)}</span>${
    conCasilla || !p.marcado
      ? ''
      : '\n<span class="dato">Se marcó como recibido desde el enlace</span>'
  }</span>`;
  return `<li>${
    conCasilla
      ? `<label><input type="checkbox" name="${PREFIJO_CASILLA}${escaparHtml(p.casilla)}">${texto}</label>`
      : texto
  }</li>`;
};

function compartio({ fotos, danos }: DatosDeInvitacion): string {
  const partes = [
    fotos ? `${fotos} ${fotos === 1 ? 'foto' : 'fotos'} del lugar` : '',
    danos ? `${danos} ${danos === 1 ? 'daño' : 'daños'}` : '',
  ].filter(Boolean);
  return partes.length > 0
    ? `<p class="nota">También compartió ${partes.join(' y ')}. Eso se ve al abrir esta invitación con una cuenta.</p>`
    : '';
}

/**
 * Lo que ve quien abre la invitación sin cuenta (BK2 G7). No se sabe quién es, así que nunca dice «confirmado» ni el nombre
 * que quien vive ahí le puso a quien arrienda.
 */
export function paginaInvitacion(datos: DatosDeInvitacion): string {
  const { codigo, inquilino, lugar, pagos, respondida_en } = datos;
  const titulo = `Los pagos que anotó ${inquilino}`;
  const conFormulario = respondida_en === null && pagos.length > 0;
  const lista = `<ul>\n${pagos.map((p) => pago(p, conFormulario)).join('\n')}\n</ul>`;
  const partes = [
    `<h1>${escaparHtml(titulo)}</h1>`,
    `<p>${escaparHtml(`Vive en «${lugar}» y lleva aquí los pagos de su arriendo. Son sus anotaciones: no son recibos.`)}</p>`,
    respondida_en
      ? `<p><strong>Se respondió desde el enlace</strong> el ${escaparHtml(fechaLargaBogota(respondida_en))}.</p>`
      : '',
    pagos.length === 0 ? '<p>Todavía no ha anotado ningún pago.</p>' : '',
    conFormulario
      ? `<form method="post" action="/i/${escaparHtml(codigo)}">
<h2>¿Cuáles recibiste?</h2>
${lista}
<input type="hidden" name="vistos" value="${escaparHtml(pagos.map((p) => p.casilla).join(','))}">
<button>Enviar respuesta</button>
<p class="nota">Solo se puede responder una vez. Queda como «Se respondió desde el enlace»: RentCheck no sabe quién lo abrió, así que no cuenta como un recibo ni como una confirmación de quien arrienda.</p>
</form>`
      : pagos.length > 0
        ? lista
        : '',
    compartio(datos),
    `<h2>¿Eres quien arrienda?</h2>
<p>Con una cuenta de RentCheck puedes llevar este arriendo: abre esta misma invitación en la app, revisa los datos y di qué pagos recibiste. Después, ${escaparHtml(inquilino)} dice si eres quien le arrienda.</p>`,
  ];
  return documento(titulo, partes.filter(Boolean).join('\n'), ESTILOS);
}
