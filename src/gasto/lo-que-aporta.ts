import type { EstadoContrato } from '@prisma/client';
import {
  abonadoPorAcuerdos,
  type AcuerdoParaCuenta,
} from '../common/acuerdo-cuenta.util';
import { saldoAFavorDe } from '../common/descuento-canon.util';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';
import { sumar } from '../common/sumar';

export interface CobroParaGasto {
  id: string;
  /** Solo los APROBADO. */
  pagos: { monto_centavos: number }[];
  descuentos: {
    periodo: Date;
    valor_centavos: number;
    quitado_en: Date | null;
  }[];
  contrato: {
    estado: EstadoContrato;
    acuerdos_pago: AcuerdoParaCuenta[];
    /** Hacen falta si terminó y tiene descuentos. */
    periodos: PeriodoEstadoCuenta[];
  };
}

export interface CuentaDelArreglo {
  /** Lo que bajó, o va a bajar, el arriendo porque quien vive ahí pagó esa parte. */
  descontado_centavos: number;
  /** Lo que pagó quien vive ahí por un cobro, directo o en cuotas. Ya está en lo recibido. */
  pagado_por_inquilino_centavos: number;
  /** Lo que suma en los gastos. */
  gastado_centavos: number;
}

/**
 * ÚNICA función que dice cuánto suma un arreglo en los gastos (BK4 J2): costo − descontado, nunca menos de cero.
 *
 * Lo que pagó quien vive ahí por un cobro NO se resta. Ingresos ya lo cuenta como recibido (todo pago APROBADO, sea cual sea
 * su concepto), así que restarlo lo contaría dos veces. Arreglo de 300, quien vive ahí paga 100: entraron 100 y salieron
 * 300, quedan −200; con un gasto de 200 darían −100.
 *
 * El descuento sí se resta: bajó lo recibido sin que esa plata saliera de quien arrienda. Arreglo de 300 que pagó quien vive
 * ahí, arriendo de 1.000 con 300 de descuento: entran 700 y sale 0. Por eso solo cuenta el que de verdad baja un mes: no el
 * que se quitó ni el de meses que el contrato terminado ya no tuvo.
 */
export function cuentaDelArreglo(
  costo_centavos: number | null,
  cobros: CobroParaGasto[],
): CuentaDelArreglo {
  const descontado_centavos = sumar(
    cobros.map(({ descuentos, contrato }) => {
      const vigentes = descuentos.filter((d) => d.quitado_en === null);
      return (
        sumar(vigentes.map((d) => d.valor_centavos)) -
        saldoAFavorDe(contrato.estado, contrato.periodos, vigentes)
      );
    }),
  );
  return {
    descontado_centavos,
    pagado_por_inquilino_centavos: sumar(
      cobros.map(
        ({ id, pagos, contrato }) =>
          sumar(pagos.map((p) => p.monto_centavos)) +
          abonadoPorAcuerdos(contrato.acuerdos_pago, {
            concepto: 'ARREGLO',
            cobro_arreglo_id: id,
          }),
      ),
    ),
    gastado_centavos: Math.max(0, (costo_centavos ?? 0) - descontado_centavos),
  };
}
