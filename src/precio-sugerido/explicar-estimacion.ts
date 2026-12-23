import { recortarEtiqueta } from '../asistente/herramientas/etiquetas';
import { formatearCop } from '../asistente/herramientas/formatear-cop';
import { porcentajeTotal } from './reglas';
import {
  AdvertenciaEstimacion,
  type Ajuste,
  type CaracteristicaAjuste,
  type ResultadoEstimacion,
} from './tipos';

const ETIQUETAS: Record<CaracteristicaAjuste, string> = {
  PARQUEADERO_DESCUBIERTO: 'parqueadero descubierto',
  PARQUEADERO_CUBIERTO: 'parqueadero cubierto',
  AMOBLADO_PARCIAL: 'amoblado parcial',
  AMOBLADO_COMPLETO: 'amoblado completo',
  REMODELADO: 'remodelación',
  A_REMODELAR: 'inmueble a remodelar',
  PISO_ALTO_SIN_ASCENSOR: 'piso alto sin ascensor',
  TRANSPORTE_CERCANO: 'transporte cercano',
  ZONAS_COMUNES: 'zonas comunes',
};

function textoOrigen(resultado: ResultadoEstimacion): string {
  if (resultado.anclas.length === 0) return '';
  const referencias = resultado.anclas.map(({ origen, cantidad }) => {
    const plural = cantidad !== 1;
    const etiqueta = origen === 'PROPIO' ? 'propio' : 'declarado';
    return `${cantidad} comparable${plural ? 's' : ''} ${etiqueta}${plural ? 's' : ''}`;
  });
  const pesos = referencias.length > 1 ? ', con igual peso por origen' : '';
  return `Se basa en ${referencias.join(' y ')}${pesos}.`;
}

function textoAjustes(ajustes: readonly Ajuste[]): string {
  if (ajustes.length === 0) return 'Sin ajustes por características.';
  const positivos = ajustes.filter((a) => a.porcentaje > 0);
  const negativos = ajustes.filter((a) => a.porcentaje < 0);
  const frases: string[] = [];
  if (positivos.length)
    frases.push(
      `Sube por ${positivos.map((a) => ETIQUETAS[a.caracteristica]).join(', ')}.`,
    );
  if (negativos.length)
    frases.push(
      `Baja por ${negativos.map((a) => ETIQUETAS[a.caracteristica]).join(', ')}.`,
    );
  const total = porcentajeTotal(ajustes);
  const suma = ajustes.reduce((s, a) => s + a.porcentaje, 0);
  const signo = total > 0 ? '+' : '';
  frases.push(
    total === suma
      ? `Ajuste total de ${signo}${total} %.`
      : `El ajuste total se limitó a ${signo}${total} %.`,
  );
  return frases.join(' ');
}

function textoTope(resultado: ResultadoEstimacion): string {
  const tope = resultado.tope_legal;
  if (!tope.aplica) return 'El tope legal no aplica a esta unidad.';
  if (tope.tope_centavos === null)
    return 'No hay tope legal calculado para esta unidad.';
  const monto = formatearCop(tope.tope_centavos);
  return resultado.advertencias.includes(
    AdvertenciaEstimacion.AJUSTADO_AL_TOPE_LEGAL,
  )
    ? `Se ajustó al tope legal de ${monto}.`
    : `El tope legal es de ${monto}.`;
}

function textoConfianza(resultado: ResultadoEstimacion): string {
  switch (resultado.confianza) {
    case 'SIN_DATOS':
      return 'Agrega comparables propios o declarados con canon y área, si la conoces.';
    case 'ALTA':
      return 'Confianza alta. Puedes afinarla con más comparables recientes.';
    case 'BAJA':
      return 'Confianza baja. Agrega comparables propios y más referencias recientes.';
    case 'MEDIA': {
      const cantidad = resultado.anclas.reduce(
        (total, ancla) => total + ancla.cantidad,
        0,
      );
      const propios = resultado.anclas.some((a) => a.origen === 'PROPIO');
      if (!propios)
        return 'Confianza media. Agrega comparables propios y verifica el área y el avalúo catastral del año actual.';
      if (cantidad < 3)
        return 'Confianza media. Agrega más comparables y verifica el área y el avalúo catastral del año actual.';
      return 'Confianza media. Verifica el área y el avalúo catastral del año actual.';
    }
  }
}

function textoInclusiones(resultado: ResultadoEstimacion): string {
  const conceptos: string[] = [];
  if (
    resultado.advertencias.includes(
      AdvertenciaEstimacion.INCLUYE_ADMINISTRACION,
    )
  )
    conceptos.push('administración');
  if (resultado.advertencias.includes(AdvertenciaEstimacion.INCLUYE_SERVICIOS))
    conceptos.push('servicios');
  return conceptos.length
    ? `Revisa por separado los conceptos incluidos (${conceptos.join(' y ')}).`
    : '';
}

/** Explicación determinista, a partir de lo que ya calculó el motor. */
export function explicarEstimacion(resultado: ResultadoEstimacion): string {
  const { rango, sugerido_centavos: sugerido } = resultado;
  const monto =
    resultado.confianza === 'SIN_DATOS'
      ? 'Sin comparables, aún no hay un canon sugerido.'
      : rango !== null && sugerido !== null
        ? `Estimación mensual de ${formatearCop(sugerido)} (entre ${formatearCop(rango.minimo_centavos)} y ${formatearCop(rango.maximo_centavos)}).`
        : 'El tope disponible impide sugerir un canon positivo.';
  const principal = [
    monto,
    textoOrigen(resultado),
    sugerido !== null ? textoAjustes(resultado.ajustes) : '',
    textoTope(resultado),
    textoConfianza(resultado),
  ]
    .filter(Boolean)
    .join(' ');
  const inclusiones = textoInclusiones(resultado);
  const descripcion = inclusiones ? `${principal} ${inclusiones}` : principal;
  return recortarEtiqueta(descripcion, 600);
}
