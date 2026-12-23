import type {
  MorosoPanel,
  PanelArrendador,
} from '../../common/panel-arrendador.util';
import { recortar } from '../filtrar-respuesta';
import { formatearCop } from '../herramientas/formatear-cop';
import type { ResultadoHerramienta } from '../herramientas/herramientas.tipos';
import { contar, textoVisible } from '../tarjetas';
import type { BorradorCobros, CobroPropuesto } from './borradores.tipos';
import { claves } from './buscar-unidad';
import { parametro } from './preparar-contrato';

export const MAXIMO_COBROS = 20;
/** Cuántos se nombran en el texto; el resto está en el borrador. */
const NOMBRADOS = 5;

const TRATAMIENTOS = new Set(
  'a don dona senor senora sr sra inquilino inquilina inquilinos todos todas todo mundo'.split(
    ' ',
  ),
);

export interface DependenciasCobros {
  panel: {
    obtener(
      arrendadorId: string,
      maximoMorosos: number,
    ): Promise<Pick<PanelArrendador, 'morosos'>>;
  };
}

/** Por nombre o, si nadie se llama así, por nombre y unidad ("el del 302"). Sin nombre, todos. */
function filtrar(
  morosos: readonly MorosoPanel[],
  persona: string | null,
): readonly MorosoPanel[] {
  const buscadas = claves(persona ?? '').filter((p) => !TRATAMIENTOS.has(p));
  if (buscadas.length === 0) return morosos;
  const con = (texto: (m: MorosoPanel) => string) =>
    morosos.filter((m) => {
      const suyas = new Set(claves(texto(m)));
      return buscadas.every((p) => suyas.has(p));
    });
  const nombre = (m: MorosoPanel) => m.inquilino?.nombre ?? '';
  const porNombre = con(nombre);
  return porNombre.length
    ? porNombre
    : con((m) => `${nombre(m)} ${m.unidad.nombre} ${m.inmueble.direccion}`);
}

const describirCobro = (c: CobroPropuesto) =>
  `${c.inquilino ?? 'Inquilino'} (${c.unidad}): ${formatearCop(c.saldo_centavos)}, ${contar(c.periodos, 'mes', 'meses')}, ${contar(c.dias_mora, 'día', 'días')} de mora`;

/**
 * Prepara los cobros a quien está en mora según el panel (una sola definición de mora). No envía ni redacta nada: el
 * mensaje lo arma la app con sus reglas de horario y frecuencia (Ley 2300 de 2023).
 */
export async function prepararCobros(
  { panel }: DependenciasCobros,
  arrendadorId: string,
  parametros: Record<string, unknown>,
): Promise<ResultadoHerramienta> {
  // Sin el máximo del panel: el total y los omitidos son los reales.
  const { morosos } = await panel.obtener(arrendadorId, Infinity);
  if (morosos.length === 0) {
    return {
      ok: true,
      texto_final: 'Hoy nadie te debe: no hay cobros por preparar.',
    };
  }
  const persona = parametro(parametros, 'persona');
  const elegidos = filtrar(morosos, persona);
  const nombrada = textoVisible(persona);
  if (elegidos.length === 0) {
    return {
      ok: true,
      texto_final: `No encontré a «${nombrada}» entre quienes te deben hoy, así que no preparé ningún cobro. Si está escrito de otra forma, dime el nombre o la unidad.`,
    };
  }

  const contratos = elegidos.slice(0, MAXIMO_COBROS).map((m) => ({
    contrato_id: m.contrato_id,
    inquilino: textoVisible(m.inquilino?.nombre) || null,
    unidad: textoVisible(m.unidad.nombre) || 'Unidad',
    saldo_centavos: m.monto_centavos,
    periodos: m.periodos,
    dias_mora: m.dias_mora,
    periodo_mas_antiguo: m.periodo_mas_antiguo,
  }));
  const borrador: BorradorCobros = {
    tipo: 'COBROS',
    contratos,
    total_centavos: elegidos.reduce((s, m) => s + m.monto_centavos, 0),
    omitidos: elegidos.length - contratos.length,
  };

  const lineas = [
    `Preparé ${contar(elegidos.length, 'cobro', 'cobros')} por ${formatearCop(borrador.total_centavos)} en total.`,
  ];
  if (elegidos.length > 1 && elegidos !== morosos) {
    lineas.push(
      `Hay ${elegidos.length} contratos que coinciden con «${nombrada}»: los incluí todos.`,
    );
  }
  const resto = elegidos.length - NOMBRADOS;
  lineas.push(
    `${contratos.slice(0, NOMBRADOS).map(describirCobro).join('; ')}${resto > 0 ? `; y ${resto} más` : ''}.`,
  );
  if (borrador.omitidos > 0) {
    lineas.push(
      `El borrador trae los ${MAXIMO_COBROS} de mayor saldo; quedan ${borrador.omitidos} por fuera.`,
    );
  }
  lineas.push(
    'No envié nada: revisa cada mensaje y confírmalo en la app, que cuida el horario permitido para cobrar.',
  );
  return { ok: true, borrador, texto_final: recortar(lineas.join('\n')) };
}
