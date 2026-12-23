import { ajustesDe, porcentajeTotal, REGLAS } from './reglas';
import {
  AdvertenciaEstimacion,
  type Comparable,
  type Confianza,
  type EntradaEstimacion,
  ORIGENES_COMPARABLE,
  type ResultadoEstimacion,
} from './tipos';

/** Los datos son válidos uno por uno, pero juntos no dan un monto usable (p. ej. un área de 0,0000001 m²). */
export class ErrorMontoEstimado extends Error {}

function validarArea(area: number | null, nombre: string): void {
  if (area !== null && (!Number.isFinite(area) || area <= 0)) {
    throw new Error(`${nombre} debe ser un área positiva y finita o null.`);
  }
}

function validarComparable(c: Comparable, indice: number): void {
  if (!Number.isSafeInteger(c.canon_centavos) || c.canon_centavos <= 0) {
    throw new Error(
      `comparables[${indice}].canon_centavos debe ser un entero positivo y seguro.`,
    );
  }
  validarArea(c.area_m2, `comparables[${indice}].area_m2`);
  if (!ORIGENES_COMPARABLE.includes(c.origen))
    throw new Error(`comparables[${indice}].origen inválido.`);
}

function mediana(valores: number[]): number {
  valores.sort((a, b) => a - b);
  const mitad = Math.floor(valores.length / 2);
  const superior = valores[mitad];
  return valores.length % 2 === 1
    ? superior
    : valores[mitad - 1] + (superior - valores[mitad - 1]) / 2;
}

/** Por origen, si es posible usar el área, la mediana se calcula en centavos por m². */
function valorAncla(
  comparables: readonly Comparable[],
  area: number | null,
): number {
  if (area !== null) {
    const porM2 = comparables.flatMap((c) =>
      c.area_m2 === null ? [] : [c.canon_centavos / c.area_m2],
    );
    if (porM2.length > 0) return mediana(porM2) * area;
  }
  return mediana(comparables.map((c) => c.canon_centavos));
}

function confianzaDe(
  entrada: EntradaEstimacion,
  hayPropios: boolean,
): Exclude<Confianza, 'SIN_DATOS'> {
  if (
    entrada.comparables.length >= 3 &&
    hayPropios &&
    entrada.area_m2 !== null &&
    entrada.tope.avaluo_anio === entrada.anio_actual
  )
    return 'ALTA';
  return entrada.comparables.length >= 2 || hayPropios ? 'MEDIA' : 'BAJA';
}

/** Si el tope positivo es menor que un múltiplo, la unidad de redondeo pasa a un centavo. */
function redondearMonto(centavos: number, tope: number | null) {
  const paso =
    tope !== null && tope < REGLAS.redondeo_centavos
      ? 1
      : REGLAS.redondeo_centavos;
  const redondeado = Math.max(paso, Math.round(centavos / paso) * paso);
  const maximo = tope === null ? Infinity : Math.floor(tope / paso) * paso;
  const monto = Math.min(redondeado, maximo);
  if (!Number.isSafeInteger(monto) || monto <= 0) {
    throw new ErrorMontoEstimado(
      'El monto estimado debe ser un entero positivo y seguro en centavos.',
    );
  }
  return { monto, ajustado: redondeado > maximo };
}

/** Cálculo puro. La IA, las consultas y los filtros de comparables están fuera del motor. */
export function estimarCanon(entrada: EntradaEstimacion): ResultadoEstimacion {
  const { comparables, area_m2, caracteristicas, tope } = entrada;
  validarArea(area_m2, 'area_m2');
  comparables.forEach(validarComparable);

  const advertencias = [AdvertenciaEstimacion.ES_ESTIMACION_NO_AVALUO];
  if (comparables.some((c) => c.origen === 'DECLARADO'))
    advertencias.push(AdvertenciaEstimacion.COMPARABLES_DECLARADOS);
  if (caracteristicas.incluye_administracion === 'SI')
    advertencias.push(AdvertenciaEstimacion.INCLUYE_ADMINISTRACION);
  if (caracteristicas.incluye_servicios === 'SI')
    advertencias.push(AdvertenciaEstimacion.INCLUYE_SERVICIOS);

  const base = {
    version_reglas: REGLAS.version,
    tope_legal: tope,
    advertencias,
  };
  if (comparables.length === 0) {
    return {
      ...base,
      confianza: 'SIN_DATOS',
      rango: null,
      sugerido_centavos: null,
      anclas: [],
      ajustes: [],
    };
  }

  const grupos = ORIGENES_COMPARABLE.map((origen) => ({
    origen,
    comparables: comparables.filter((c) => c.origen === origen),
  })).filter((g) => g.comparables.length > 0);
  const peso = 1 / grupos.length;
  const anclas = grupos.map((g) => ({
    origen: g.origen,
    cantidad: g.comparables.length,
    peso,
  }));
  const ancla = grupos.reduce(
    (total, g) => total + valorAncla(g.comparables, area_m2) * peso,
    0,
  );
  const confianza = confianzaDe(
    entrada,
    grupos.some((g) => g.origen === 'PROPIO'),
  );
  const ajustes = ajustesDe(caracteristicas);
  const parcial = { ...base, confianza, anclas, ajustes };

  const topeCentavos = tope.aplica ? tope.tope_centavos : null;
  if (
    topeCentavos !== null &&
    (!Number.isSafeInteger(topeCentavos) || topeCentavos < 0)
  )
    throw new Error(
      'tope_centavos debe ser un entero seguro no negativo o null.',
    );
  if (topeCentavos === 0) {
    advertencias.push(AdvertenciaEstimacion.AJUSTADO_AL_TOPE_LEGAL);
    return { ...parcial, rango: null, sugerido_centavos: null };
  }

  const sugerido = ancla * (1 + porcentajeTotal(ajustes) / 100);
  if (!Number.isFinite(sugerido) || sugerido <= 0)
    throw new ErrorMontoEstimado(
      'No se pudo calcular un monto estimado positivo y finito.',
    );
  const amplitud = REGLAS.rango[confianza] / 100;
  const minimo = redondearMonto(sugerido * (1 - amplitud), topeCentavos);
  const valor = redondearMonto(sugerido, topeCentavos);
  const maximo = redondearMonto(sugerido * (1 + amplitud), topeCentavos);
  if (minimo.ajustado || valor.ajustado || maximo.ajustado)
    advertencias.push(AdvertenciaEstimacion.AJUSTADO_AL_TOPE_LEGAL);

  return {
    ...parcial,
    sugerido_centavos: valor.monto,
    rango: { minimo_centavos: minimo.monto, maximo_centavos: maximo.monto },
  };
}
