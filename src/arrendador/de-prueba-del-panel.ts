import type { AcuerdoParaCuenta } from '../common/acuerdo-cuenta.util';
import type {
  ContratoDelPanel,
  PagoParaPanel,
  PanelArrendador,
} from '../common/panel-arrendador.util';
import type { DePruebaDelPanelDto } from './dto/panel-arrendador.dto';

interface Marcado {
  es_de_prueba: boolean;
}
/** Como lo lee el servicio: cada pago, también los de las cuotas, dice si es de prueba. */
export type ContratoConMarcas = Omit<
  ContratoDelPanel,
  'pagos' | 'acuerdos_pago'
> & {
  pagos: (PagoParaPanel & Marcado)[];
  acuerdos_pago: (Omit<AcuerdoParaCuenta, 'cuotas'> & {
    cuotas: (Omit<AcuerdoParaCuenta['cuotas'][number], 'pagos'> & {
      pagos: (AcuerdoParaCuenta['cuotas'][number]['pagos'][number] & Marcado)[];
    })[];
  })[];
};

const deVerdad = <P extends Marcado>(pagos: P[]): P[] =>
  pagos.filter((p) => !p.es_de_prueba);

/** Los mismos contratos como si los pagos de prueba no existieran. */
export const sinLosDePrueba = (
  contratos: ContratoConMarcas[],
): ContratoDelPanel[] =>
  contratos.map((c) => ({
    ...c,
    pagos: deVerdad(c.pagos),
    acuerdos_pago: c.acuerdos_pago.map((a) => ({
      ...a,
      cuotas: a.cuotas.map((q) => ({ ...q, pagos: deVerdad(q.pagos) })),
    })),
  }));

/**
 * Cuánto de lo que dice el Panel es de prueba (BK4 J6): lo que dice con esos pagos menos lo que diría sin ellos, con la misma
 * función. Las cifras de siempre no cambian. Sin `sin` no hay ninguno: todo en cero.
 */
export function dePruebaDelPanel(
  con: PanelArrendador,
  sin: PanelArrendador = con,
): DePruebaDelPanelDto {
  return {
    ingresos_mes_centavos:
      con.ingresos_mes_centavos - sin.ingresos_mes_centavos,
    recaudo_aprobado_centavos:
      con.recaudo.aprobado_centavos - sin.recaudo.aprobado_centavos,
    total_anio_centavos:
      con.anio.total_actual_centavos - sin.anio.total_actual_centavos,
    total_anio_anterior_centavos:
      con.anio.total_anterior_centavos - sin.anio.total_anterior_centavos,
    ultimos_12_meses: con.ultimos_12_meses.map((mes, i) => ({
      mes: mes.mes,
      actual_centavos:
        mes.actual_centavos - sin.ultimos_12_meses[i].actual_centavos,
      anterior_centavos:
        mes.anterior_centavos - sin.ultimos_12_meses[i].anterior_centavos,
    })),
    por_inmueble: con.por_inmueble.map((inmueble) => ({
      inmueble_id: inmueble.inmueble_id,
      // Sin los de prueba, el orden de los inmuebles puede ser otro.
      ingresos_anio_centavos:
        inmueble.ingresos_anio_centavos -
        (sin.por_inmueble.find((i) => i.inmueble_id === inmueble.inmueble_id)
          ?.ingresos_anio_centavos ?? 0),
    })),
  };
}
