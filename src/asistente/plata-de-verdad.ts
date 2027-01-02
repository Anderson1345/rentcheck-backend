import type { PanelArrendadorDto } from '../arrendador/dto/panel-arrendador.dto';

/** Va junto a toda cifra de prueba que llegue al modelo. */
export const NOTA_DE_PRUEBA =
  'Los pagos de prueba en línea no son plata de verdad: no los sumes ni digas que se recibieron.';

/** Lo del Panel que lee el asistente para hablar de ingresos. */
type Panel = Pick<
  PanelArrendadorDto,
  'ingresos_mes_centavos' | 'anio' | 'por_inmueble'
> &
  Partial<Pick<PanelArrendadorDto, 'de_prueba'>>;

const porcentaje = (actual: number, anterior: number): number | null =>
  anterior === 0 ? null : Math.round(((actual - anterior) / anterior) * 100);

/**
 * El Panel como lo ve el asistente (BK4 J6): lo recibido, sin los pagos de prueba. El Panel de la app los suma y los dice
 * aparte; aquí el modelo solo copia una cifra, así que se le da la de verdad. Sin pagos de prueba es el mismo.
 */
export function conPlataDeVerdad<P extends Panel>(panel: P): P {
  const p = panel.de_prueba;
  const hay = p?.ultimos_12_meses.some(
    (m) => m.actual_centavos || m.anterior_centavos,
  );
  if (!p || !hay) return panel;
  const mes = new Map(p.ultimos_12_meses.map((m) => [m.mes, m]));
  const inmueble = new Map(
    p.por_inmueble.map((i) => [i.inmueble_id, i.ingresos_anio_centavos]),
  );
  const { anio } = panel;
  const total_actual_centavos =
    anio.total_actual_centavos - p.total_anio_centavos;
  const total_anterior_centavos =
    anio.total_anterior_centavos - p.total_anio_anterior_centavos;
  return {
    ...panel,
    ingresos_mes_centavos:
      panel.ingresos_mes_centavos - p.ingresos_mes_centavos,
    anio: {
      ...anio,
      total_actual_centavos,
      total_anterior_centavos,
      variacion_porcentual: porcentaje(
        total_actual_centavos,
        total_anterior_centavos,
      ),
      meses: anio.meses.map((m) => ({
        ...m,
        actual_centavos:
          m.actual_centavos - (mes.get(m.mes)?.actual_centavos ?? 0),
        anterior_centavos:
          m.anterior_centavos - (mes.get(m.mes)?.anterior_centavos ?? 0),
      })),
    },
    por_inmueble: panel.por_inmueble.map((i) => ({
      ...i,
      ingresos_anio_centavos:
        i.ingresos_anio_centavos - (inmueble.get(i.inmueble_id) ?? 0),
    })),
  };
}
