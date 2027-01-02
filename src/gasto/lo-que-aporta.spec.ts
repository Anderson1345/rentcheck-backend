import type { AcuerdoParaCuenta } from '../common/acuerdo-cuenta.util';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';
import { sumar } from '../common/sumar';
import { type CobroParaGasto, cuentaDelArreglo } from './lo-que-aporta';

const COSTO = 300;
const mes = (n: number) => new Date(Date.UTC(2030, n, 1));
const periodo = (n: number) => ({ periodo: mes(n) }) as PeriodoEstadoCuenta;
const descuento = (n: number, valor_centavos: number, quitado = false) => ({
  periodo: mes(n),
  valor_centavos,
  quitado_en: quitado ? mes(n) : null,
});
/** Un acuerdo por lo que falta del cobro, con una cuota. */
const acuerdo = (
  valor_centavos: number,
  pagado: number,
  estado: 'APROBADO' | 'PENDIENTE' = 'APROBADO',
): AcuerdoParaCuenta => ({
  id: 'a',
  estado: 'VIGENTE',
  cubiertos: [
    {
      concepto: 'ARREGLO',
      periodo: null,
      cobro_arreglo_id: 'c',
      valor_centavos,
    },
  ],
  cuotas: [
    {
      id: 'q',
      numero: 1,
      valor_centavos,
      vence: mes(1),
      pagos: [{ estado, monto_centavos: pagado, medio: null }],
    },
  ],
});
const cobro = (
  datos: Partial<Omit<CobroParaGasto, 'contrato'>> = {},
  contrato: Partial<CobroParaGasto['contrato']> = {},
): CobroParaGasto => ({
  id: 'c',
  pagos: [],
  descuentos: [],
  ...datos,
  contrato: {
    estado: 'ACTIVO',
    acuerdos_pago: [],
    periodos: [],
    ...contrato,
  },
});

/** `puso`: lo que sacó de su bolsillo quien arrienda. `pagado`: lo que entró, y ya está en Ingresos. */
const CASOS: {
  caso: string;
  costo?: number | null;
  cobros: CobroParaGasto[];
  pagado?: number;
  puso: number;
}[] = [
  { caso: 'lo pagó todo quien arrienda', cobros: [], puso: 300 },
  {
    caso: 'quien vive ahí pagó una parte: ya está en lo recibido, no se resta otra vez',
    cobros: [cobro({ pagos: [{ monto_centavos: 100 }] })],
    pagado: 100,
    puso: 300,
  },
  {
    caso: 'la pagó en cuotas de un acuerdo',
    cobros: [cobro({}, { acuerdos_pago: [acuerdo(200, 150)] })],
    pagado: 150,
    puso: 300,
  },
  {
    caso: 'una parte directo y otra en cuotas',
    cobros: [
      cobro(
        { pagos: [{ monto_centavos: 50 }] },
        { acuerdos_pago: [acuerdo(250, 250)] },
      ),
    ],
    pagado: 300,
    puso: 300,
  },
  {
    caso: 'una cuota sin aprobar todavía no es plata',
    cobros: [cobro({}, { acuerdos_pago: [acuerdo(200, 150, 'PENDIENTE')] })],
    puso: 300,
  },
  {
    caso: 'un cobro retirado, no aceptado, perdonado o con el pago anulado: nada entró',
    cobros: [cobro()],
    puso: 300,
  },
  {
    caso: 'lo pagó todo quien vive ahí y se le descuenta, en meses pasados y por venir',
    cobros: [
      cobro(
        { descuentos: [descuento(0, 200), descuento(1, 100)] },
        { periodos: [periodo(0)] },
      ),
    ],
    puso: 0,
  },
  {
    caso: 'quien vive ahí pagó una parte y se le descuenta',
    cobros: [cobro({ descuentos: [descuento(0, 120)] })],
    puso: 180,
  },
  {
    caso: 'un descuento quitado a mitad: lo quitado ya no baja lo recibido',
    cobros: [
      cobro({ descuentos: [descuento(0, 200), descuento(1, 100, true)] }),
    ],
    puso: 100,
  },
  {
    caso: 'el contrato terminó antes: lo que no se alcanzó a descontar lo debe quien arrienda',
    cobros: [
      cobro(
        { descuentos: [descuento(0, 200), descuento(1, 100)] },
        { estado: 'TERMINADO_ANTICIPADAMENTE', periodos: [periodo(0)] },
      ),
    ],
    puso: 100,
  },
  {
    caso: 'los dos sentidos a la vez',
    cobros: [
      cobro({ pagos: [{ monto_centavos: 80 }] }),
      cobro({ id: 'd', descuentos: [descuento(0, 120)] }),
    ],
    pagado: 80,
    puso: 180,
  },
  {
    caso: 'se descontó más de lo anotado: nunca es negativo',
    costo: 100,
    cobros: [cobro({ descuentos: [descuento(0, 300)] })],
    puso: 0,
  },
  {
    caso: 'sin costo anotado',
    costo: null,
    cobros: [cobro({ descuentos: [descuento(0, 300)] })],
    puso: 0,
  },
  { caso: 'no costó nada', costo: 0, cobros: [], puso: 0 },
];

describe('Lo que suma un arreglo en los gastos (BK4 J2)', () => {
  it.each(CASOS)('$caso', ({ costo = COSTO, cobros, pagado = 0, puso }) => {
    const cuenta = cuentaDelArreglo(costo, cobros);
    expect(cuenta.gastado_centavos).toBe(puso);
    expect(cuenta.pagado_por_inquilino_centavos).toBe(pagado);
  });

  it('con 100 de 300 pagados por quien vive ahí quedan −200, no −100', () => {
    const cobros = [cobro({ pagos: [{ monto_centavos: 100 }] })];
    const recibido = sumar(
      cobros.flatMap((c) => c.pagos).map((p) => p.monto_centavos),
    );
    const { gastado_centavos } = cuentaDelArreglo(COSTO, cobros);
    expect(recibido - gastado_centavos).toBe(-200);
  });
});
