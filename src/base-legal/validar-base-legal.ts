import { EntradaBaseLegal, RolBaseLegal } from './base-legal.tipos';

const ROLES_VALIDOS: readonly RolBaseLegal[] = ['ARRENDADOR', 'INQUILINO'];
const ESTADOS_VALIDOS: readonly EntradaBaseLegal['estado'][] = [
  'VERIFICADA',
  'PENDIENTE',
];

function validarTexto(id: string, campo: string, valor: string): void {
  if (typeof valor !== 'string' || valor.trim().length === 0) {
    throw new Error(`La entrada "${id}" tiene el campo "${campo}" vacío.`);
  }
}

function esFechaCalendarioValida(fecha: string): boolean {
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!coincidencia) {
    return false;
  }

  const anio = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const dia = Number(coincidencia[3]);
  if (anio < 1 || mes < 1 || mes > 12 || dia < 1) {
    return false;
  }

  const bisiesto = anio % 4 === 0 && (anio % 100 !== 0 || anio % 400 === 0);
  const diasPorMes = [
    31,
    bisiesto ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return dia <= diasPorMes[mes - 1];
}

function fechaActualBogota(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const obtener = (tipo: Intl.DateTimeFormatPartTypes): string =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${obtener('year')}-${obtener('month')}-${obtener('day')}`;
}

function validarFecha(
  id: string,
  campo: string,
  fecha: string,
  fechaReferencia: string,
): void {
  if (!esFechaCalendarioValida(fecha)) {
    throw new Error(
      `La entrada "${id}" tiene el campo "${campo}" con una fecha inválida; use YYYY-MM-DD.`,
    );
  }
  if (fecha > fechaReferencia) {
    throw new Error(
      `La entrada "${id}" tiene el campo "${campo}" en el futuro respecto a ${fechaReferencia}.`,
    );
  }
}

/** Valida consistencia, fechas y campos de una lista de entradas curadas. */
export function validarEntradasBaseLegal(
  entradas: readonly EntradaBaseLegal[],
  fechaReferencia = fechaActualBogota(),
): void {
  if (!esFechaCalendarioValida(fechaReferencia)) {
    throw new Error(
      'El campo "fechaReferencia" debe ser una fecha YYYY-MM-DD válida.',
    );
  }

  const ids = new Set<string>();
  for (const entrada of entradas) {
    const { id } = entrada;
    if (ids.has(id)) {
      throw new Error(`La entrada "${id}" repite el campo "id".`);
    }
    ids.add(id);

    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
      throw new Error(
        `La entrada "${id}" tiene el campo "id" fuera de kebab-case.`,
      );
    }

    validarTexto(id, 'norma', entrada.norma);
    validarTexto(id, 'articulo', entrada.articulo);
    validarTexto(id, 'titulo', entrada.titulo);
    validarTexto(id, 'resumen', entrada.resumen);
    validarTexto(id, 'fuenteUrl', entrada.fuenteUrl);
    if (entrada.resumen.length > 600) {
      throw new Error(
        `La entrada "${id}" supera 600 caracteres en el campo "resumen".`,
      );
    }

    if (entrada.visiblePara.length === 0) {
      throw new Error(`La entrada "${id}" tiene el campo "visiblePara" vacío.`);
    }
    if (new Set(entrada.visiblePara).size !== entrada.visiblePara.length) {
      throw new Error(
        `La entrada "${id}" tiene valores duplicados en el campo "visiblePara".`,
      );
    }
    for (const rol of entrada.visiblePara) {
      if (!ROLES_VALIDOS.includes(rol)) {
        throw new Error(
          `La entrada "${id}" tiene un rol inválido en el campo "visiblePara".`,
        );
      }
    }

    if (entrada.etiquetas.length < 2) {
      throw new Error(
        `La entrada "${id}" necesita al menos dos valores en el campo "etiquetas".`,
      );
    }
    if (entrada.etiquetas.some((etiqueta) => etiqueta.trim().length === 0)) {
      throw new Error(
        `La entrada "${id}" tiene una etiqueta vacía en el campo "etiquetas".`,
      );
    }
    if (new Set(entrada.etiquetas).size !== entrada.etiquetas.length) {
      throw new Error(
        `La entrada "${id}" tiene valores duplicados en el campo "etiquetas".`,
      );
    }

    let url: URL;
    try {
      url = new URL(entrada.fuenteUrl);
    } catch {
      throw new Error(
        `La entrada "${id}" tiene una URL no parseable en el campo "fuenteUrl".`,
      );
    }
    if (url.protocol !== 'https:') {
      throw new Error(
        `La entrada "${id}" requiere HTTPS en el campo "fuenteUrl".`,
      );
    }

    validarFecha(
      id,
      'fechaVerificacion',
      entrada.fechaVerificacion,
      fechaReferencia,
    );
    if (!ESTADOS_VALIDOS.includes(entrada.estado)) {
      throw new Error(
        `La entrada "${id}" tiene un estado inválido en el campo "estado".`,
      );
    }
  }
}
