import type { Parqueadero, RespaldoPedido } from '@prisma/client';
import { ESTILOS_FORMULARIO } from '../../enlace/enlace-html';
import { fechaLarga, montoEnPesos } from '../../recibo/formato-recibo';
import { documento, escaparHtml } from '../../recibo/verificacion-html';
import type {
  AnuncioPublicoDto,
  RenglonDelMesDto,
} from '../dto/anuncio-publico.dto';
import type { ConceptoDelMes, OrigenDato } from '../tipos';
import { urlDelAnuncio } from './codigo-de-anuncio';
import { queIncluye, zonaEnTexto } from './texto-del-anuncio';

const ESTILOS = `${ESTILOS_FORMULARIO}
h2{font-size:17px;margin:24px 0 4px}
dd{word-break:normal;overflow-wrap:anywhere}
.zona{color:#4b5563;margin:0 0 16px}
.fotos{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 16px}
.fotos a:first-child{grid-column:1/-1}
.fotos img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px;background:#e5e7eb}
.total{font-size:26px;font-weight:700;margin:0}
.origen{display:block;font-size:13px;font-weight:400;color:#6b7280}
.texto{white-space:pre-line;overflow-wrap:anywhere}
`;

const CONCEPTO: Record<ConceptoDelMes, string> = {
  ARRIENDO: 'Arriendo',
  ADMINISTRACION: 'Administración',
  SERVICIOS: 'Servicios',
};
/** De dónde sale cada valor (R17). */
const ORIGEN: Record<OrigenDato, string> = {
  DECLARADO: 'Lo dice quien arrienda',
  ESTIMADO: 'Es un estimado: cambia cada mes',
  REGISTRO: 'Sale de los registros de RentCheck',
};
const PARQUEADERO: Record<Parqueadero, string> = {
  NO_TIENE: 'No tiene',
  INCLUIDO: 'Incluido',
  APARTE: 'Tiene, y se paga aparte',
};
const RESPALDO: Record<RespaldoPedido, string> = {
  CODEUDOR: 'Codeudor',
  POLIZA: 'Póliza de arrendamiento',
  NINGUNO: 'Nada',
};
const SI_O_NO = (valor: boolean | null) =>
  valor === null ? null : valor ? 'Sí' : 'No';

const dato = (nombre: string, valor: string | number | null, origen = '') =>
  valor === null
    ? ''
    : `<dt>${escaparHtml(nombre)}</dt><dd>${escaparHtml(String(valor))}${origen && `<span class="origen">${escaparHtml(origen)}</span>`}</dd>`;

function renglon({
  concepto,
  valor_centavos,
  incluido,
  origen,
}: RenglonDelMesDto): string {
  if (incluido) {
    return dato(CONCEPTO[concepto], 'Va en el arriendo', ORIGEN.DECLARADO);
  }
  return dato(
    CONCEPTO[concepto],
    valor_centavos > 0 ? montoEnPesos(valor_centavos) : 'No se paga',
    valor_centavos > 0 ? ORIGEN[origen] : ORIGEN.DECLARADO,
  );
}

function galeria(anuncio: AnuncioPublicoDto): string {
  const fotos = anuncio.fotos.flatMap(({ url, miniatura_url }) => {
    const chica = miniatura_url ?? url;
    return chica ? [{ grande: url ?? chica, chica }] : [];
  });
  if (fotos.length === 0) {
    return '<p class="nota">Las fotos no cargaron. Intenta en un momento.</p>';
  }
  return `<div class="fotos">
${fotos
  .map(
    ({ grande, chica }, i) =>
      `<a href="${escaparHtml(grande)}"><img src="${escaparHtml(chica)}" alt="Foto ${i + 1} de ${fotos.length}"${i > 0 ? ' loading="lazy"' : ''}></a>`,
  )
  .join('\n')}
</div>`;
}

/** Lo que muestra WhatsApp al pegar la dirección. La foto va por `/foto` porque una dirección firmada vence. */
function vistaPrevia(anuncio: AnuncioPublicoDto): string {
  const url = urlDelAnuncio(anuncio.codigo);
  const etiquetas: [string, string][] = [
    ['og:type', 'website'],
    ['og:site_name', 'RentCheck'],
    ['og:locale', 'es_CO'],
    ['og:title', anuncio.titulo],
    ['og:description', `${zonaEnTexto(anuncio)}. ${total(anuncio)}`],
    ['og:url', url],
    ['og:image', `${url}/foto`],
  ];
  return etiquetas
    .map(
      ([propiedad, valor]) =>
        `\n<meta property="${propiedad}" content="${escaparHtml(valor)}">`,
    )
    .join('');
}

const total = ({ al_mes }: AnuncioPublicoDto) =>
  `${montoEnPesos(al_mes.total_centavos)} al mes ${queIncluye(al_mes)}`.trim();

/**
 * La página de un anuncio que se ve (BK3 H3). Recibe el mismo cuerpo público que la búsqueda y nada más, así que no tiene de
 * dónde sacar nada privado (R16). Pura.
 */
export function paginaAnuncio(anuncio: AnuncioPublicoDto): string {
  const { al_mes } = anuncio;
  const incluye = queIncluye(al_mes);
  const partes = [
    `<h1>${escaparHtml(anuncio.titulo)}</h1>
<p class="zona">${escaparHtml(zonaEnTexto(anuncio))}</p>`,
    galeria(anuncio),
    `<p class="total">${escaparHtml(montoEnPesos(al_mes.total_centavos))}</p>
<p class="zona">${escaparHtml(`al mes ${incluye}`.trim())}</p>`,
    `<a class="boton" href="rentcheck://anuncio/${escaparHtml(anuncio.codigo)}">Preguntar en la app</a>
<p class="nota">¿El botón no hace nada? Instala RentCheck en tu celular y vuelve a abrir esta página.</p>`,
    `<h2>Cuánto se paga al mes</h2>
<dl>${al_mes.renglones.map(renglon).join('')}</dl>`,
    anuncio.sin_deposito
      ? '<p class="nota">En vivienda no se paga depósito: la ley no deja pedirlo (Ley 820 de 2003, artículo 16).</p>'
      : '',
    `<h2>El lugar</h2>
<dl>${[
      dato(
        'Libre',
        anuncio.libre_desde
          ? `Desde el ${fechaLarga(new Date(anuncio.libre_desde))}`
          : 'Ya',
      ),
      dato(
        'Área',
        anuncio.metros_cuadrados && `${anuncio.metros_cuadrados} m²`,
      ),
      dato('Habitaciones', anuncio.numero_habitaciones),
      dato('Baños', anuncio.numero_banos),
      dato('Piso', anuncio.piso),
      dato('Ascensor', SI_O_NO(anuncio.ascensor)),
      dato('Mascotas', SI_O_NO(anuncio.acepta_mascotas)),
      dato('Amoblado', SI_O_NO(anuncio.amoblado)),
      dato(
        'Parqueadero',
        anuncio.parqueadero && PARQUEADERO[anuncio.parqueadero],
      ),
      dato(
        'Qué piden como respaldo',
        anuncio.respaldo_pedido && RESPALDO[anuncio.respaldo_pedido],
      ),
    ].join('')}</dl>`,
    anuncio.descripcion
      ? `<p class="texto">${escaparHtml(anuncio.descripcion)}</p>`
      : '',
    `<p class="nota">Arrienda: ${escaparHtml(anuncio.arrienda)}. Los datos del lugar los dio quien arrienda; RentCheck no los comprobó.</p>
<p class="nota">No mandes plata para apartar el lugar sin haberlo visto ni firmado. RentCheck no recibe ni pide pagos por un anuncio.</p>`,
  ];
  return documento(
    anuncio.titulo,
    partes.filter(Boolean).join('\n'),
    ESTILOS,
    vistaPrevia(anuncio),
  );
}

const aviso = (titulo: string, texto: string) =>
  documento(
    titulo,
    `<h1>${escaparHtml(titulo)}</h1>
<p>${escaparHtml(texto)}</p>`,
  );

export const paginaYaSeArrendo = () =>
  aviso('Ya se arrendó', 'Este lugar ya no está disponible.');

/** La misma para todo lo que no se ve: no dice si está pausado, por confirmar o en revisión. */
export const paginaNoDisponible = () =>
  aviso(
    'Ahora no está disponible',
    'Este anuncio no se puede ver por ahora. Intenta más tarde.',
  );

export const paginaNoEsta = () =>
  aviso(
    'No encontramos este anuncio',
    'Revisa que la dirección o el código QR estén completos.',
  );
