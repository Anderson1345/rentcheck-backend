import { documento, escaparHtml } from '../recibo/verificacion-html';
import {
  CON_QUIEN,
  DATOS_POR_TABLA,
  POLITICA_ES_BORRADOR,
  POLITICA_VIGENTE_DESDE,
  QUE_ES_PUBLICO,
  VERSION_POLITICA,
} from './politica';

export interface ResponsableDatos {
  nombre: string | null;
  correo: string | null;
}

const ESTILOS = `
main{max-width:720px}
h2{font-size:18px;margin:28px 0 8px}
h3{font-size:15px;margin:16px 0 2px}
p,li{margin:4px 0}
ul{padding-left:20px}
.borrador{background:#fef3c7;color:#92400e;border-radius:12px;padding:12px 16px;font-weight:600}
`;

const parrafo = (texto: string) => `<p>${escaparHtml(texto)}</p>`;
const lista = (filas: string[]) =>
  `<ul>${filas.map((fila) => `<li>${escaparHtml(fila)}</li>`).join('')}</ul>`;

/** Si falta un dato del responsable, la página lo dice: no se inventa. */
function responsable({ nombre, correo }: ResponsableDatos): string {
  return [
    parrafo(
      nombre
        ? `Responsable: ${nombre}.`
        : 'El nombre del responsable todavía no está publicado aquí.',
    ),
    parrafo(
      correo
        ? `Para consultas y reclamos escribe a ${correo}.`
        : 'El correo para consultas y reclamos todavía no está publicado aquí.',
    ),
  ].join('\n');
}

function datos(): string {
  return Object.values(DATOS_POR_TABLA)
    .filter((fila) => fila !== null)
    .map(
      ({ que, para, cuanto }) =>
        `<h3>${escaparHtml(que)}</h3>\n${parrafo(`Para qué: ${para}`)}\n${parrafo(`Cuánto: ${cuanto}`)}`,
    )
    .join('\n');
}

export function paginaPolitica(quien: ResponsableDatos): string {
  const cuerpo = [
    '<h1>Cómo cuidamos tus datos</h1>',
    parrafo(
      `Versión ${VERSION_POLITICA}. Rige desde el ${POLITICA_VIGENTE_DESDE}.`,
    ),
    POLITICA_ES_BORRADOR
      ? '<p class="borrador">Borrador para revisión. Falta que lo revise una persona experta en protección de datos.</p>'
      : '',
    '<h2>Quién responde por tus datos</h2>',
    responsable(quien),
    '<h2>Qué guardamos, para qué y por cuánto tiempo</h2>',
    datos(),
    '<h2>Qué ve cualquiera en un anuncio</h2>',
    parrafo(
      'Los anuncios de lugares en arriendo se ven sin cuenta. En un anuncio sale:',
    ),
    lista([...QUE_ES_PUBLICO.sale]),
    parrafo('Nunca sale:'),
    lista([...QUE_ES_PUBLICO.nunca_sale]),
    parrafo(QUE_ES_PUBLICO.cuanto),
    '<h2>Con quién se comparte</h2>',
    lista(CON_QUIEN.map(({ quien, que }) => `${quien}. ${que}`)),
    parrafo('No vendemos tus datos ni los usamos para publicidad.'),
    '<h2>Tus derechos</h2>',
    parrafo('La Ley 1581 de 2012 te da derecho a:'),
    lista([
      'Saber qué datos tuyos tenemos y pedir una copia, gratis.',
      'Actualizarlos y corregirlos.',
      'Pedir prueba de la autorización que diste.',
      'Saber para qué se han usado.',
      'Retirar tu autorización o pedir que se borren, salvo lo que deba conservarse por la ley o por un contrato.',
      'Quejarte ante la Superintendencia de Industria y Comercio, después de reclamar aquí.',
    ]),
    parrafo(
      'La foto de la cédula es opcional. Nadie está obligado a autorizar el uso de datos sensibles.',
    ),
    '<h2>Cómo consultar y reclamar</h2>',
    lista([
      'En la app puedes ver tus datos, corregir tu nombre y tu teléfono, cerrar tus sesiones y cerrar tu cuenta.',
      'Consultas: respondemos en máximo 10 días hábiles.',
      'Reclamos: respondemos en máximo 15 días hábiles.',
      'Si necesitamos más tiempo, te decimos por qué y cuándo respondemos: hasta 5 días hábiles más en una consulta y hasta 8 en un reclamo.',
    ]),
    '<h2>Si cierras tu cuenta</h2>',
    parrafo(
      'Borramos tu nombre, correo, teléfono, cédula, contraseña, foto de la cédula y sesiones de tu cuenta. Los contratos, pagos, recibos, el registro de cambios y los PDF se conservan como se hicieron, con los nombres que llevan, porque también son de la otra parte.',
    ),
    parrafo(
      'Si tienes anuncios, se quitan. Tus conversaciones se cierran, las visitas pendientes se cancelan y a la otra persona le avisamos que cerraste la cuenta, sin decir tu nombre. Se borran el texto de tus mensajes, lo que guardaste, tus búsquedas y tus bloqueos. Si arriendas, los mensajes que escribiste en una conversación que terminó en contrato se conservan con él.',
    ),
  ];
  return documento(
    'Política de datos personales',
    cuerpo.filter(Boolean).join('\n'),
    ESTILOS,
  );
}
