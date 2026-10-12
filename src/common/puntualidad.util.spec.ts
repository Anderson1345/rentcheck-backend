import { hoyEnBogota } from './hoy-bogota.util';
import { EstadoPeriodo, PeriodoEstadoCuenta } from './estado-cuenta.util';
import { PagoAprobadoConFecha, puntualidad } from './puntualidad.util';

// B-87. El reloj es falso (solo `Date`): "hoy" es el 15/03/2027 en Bogotá, sin depender del día en que se
// corra. Los períodos y pagos de cada prueba se arman con fechas de ese mismo año.
const AHORA = new Date('2027-03-15T17:00:00.000Z');
const SOLO_DATE = [
  'hrtime',
  'nextTick',
  'performance',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'setImmediate',
  'clearImmediate',
  'setInterval',
  'clearInterval',
  'setTimeout',
  'clearTimeout',
] as const;

beforeEach(() => {
  jest.useFakeTimers({ now: AHORA, doNotFake: [...SOLO_DATE] });
});
afterEach(() => {
  jest.useRealTimers();
});

const CANON = 1_000_000;
const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);

/** Período del mes `mes` (AAAA-MM) con fecha límite `limite` (AAAA-MM-DD). */
function periodo(
  mes: string,
  limite: string,
  estado: EstadoPeriodo,
  aprobado = 0,
): PeriodoEstadoCuenta {
  return {
    periodo: dia(`${mes}-01`),
    fecha_limite: dia(limite),
    canon_vigente_centavos: CANON,
    monto_aprobado_centavos: aprobado,
    estado,
  };
}

let ordenDeCreacion = 0;
/** Pago aprobado del mes `mes`, reportado el día `reportado`. */
function pago(
  mes: string,
  reportado: string,
  monto = CANON,
  creadoEn?: Date,
): PagoAprobadoConFecha {
  ordenDeCreacion += 1;
  return {
    periodo: dia(`${mes}-01`),
    monto_centavos: monto,
    fecha_reportada: dia(reportado),
    creado_en:
      creadoEn ?? new Date(Date.UTC(2027, 0, 1, 12, 0, ordenDeCreacion)),
  };
}

describe('puntualidad (B-87)', () => {
  it('hoy es el 15/03/2027 en Bogotá (reloj falso)', () => {
    expect(hoyEnBogota().toISOString().slice(0, 10)).toBe('2027-03-15');
  });

  it('todo a tiempo: tres períodos pagados antes de su fecha límite', () => {
    const periodos = [
      periodo('2027-01', '2027-01-05', 'PAGADO', CANON),
      periodo('2027-02', '2027-02-05', 'PAGADO', CANON),
      periodo('2027-03', '2027-03-05', 'PAGADO', CANON),
    ];
    const pagos = [
      pago('2027-01', '2027-01-03'),
      pago('2027-02', '2027-02-05'), // el mismo día de la fecha límite: a tiempo
      pago('2027-03', '2027-03-01'),
    ];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 3,
      total: 3,
    });
  });

  it('uno tarde: pagado un día después de la fecha límite cuenta en total y no a tiempo', () => {
    const periodos = [
      periodo('2027-01', '2027-01-05', 'PAGADO', CANON),
      periodo('2027-02', '2027-02-05', 'PAGADO', CANON),
    ];
    const pagos = [
      pago('2027-01', '2027-01-04'),
      pago('2027-02', '2027-02-06'),
    ];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 1,
      total: 2,
    });
  });

  it('pagado por adelantado (en el mes anterior) cuenta como a tiempo', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PAGADO', CANON)];
    const pagos = [pago('2027-02', '2027-01-10')];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 1,
      total: 1,
    });
  });

  it('PARCIAL cuenta en total y nunca a tiempo, aunque el pago parcial haya sido temprano', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PARCIAL', 400_000)];
    const pagos = [pago('2027-02', '2027-02-01', 400_000)];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 1,
    });
  });

  it('VENCIDO (sin pago aprobado) cuenta en total y no a tiempo', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'VENCIDO')];
    expect(puntualidad(periodos, [], hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 1,
    });
  });

  it('EN_REVISION no cuenta ni en total ni a tiempo hasta que se resuelva', () => {
    const periodos = [
      periodo('2027-01', '2027-01-05', 'PAGADO', CANON),
      periodo('2027-02', '2027-02-05', 'EN_REVISION'),
    ];
    const pagos = [pago('2027-01', '2027-01-04')];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 1,
      total: 1,
    });
  });

  it('el período cuya fecha límite es hoy no cuenta (estricto: < hoy), esté pagado o no', () => {
    const periodos = [
      periodo('2027-03', '2027-03-15', 'PAGADO', CANON),
      periodo('2027-04', '2027-03-15', 'PENDIENTE'),
    ];
    const pagos = [pago('2027-03', '2027-03-10')];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 0,
    });
  });

  it('un período pagado por adelantado cuya fecha límite aún no llega no cuenta', () => {
    const periodos = [periodo('2027-04', '2027-04-05', 'PAGADO', CANON)];
    const pagos = [pago('2027-04', '2027-03-01')];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 0,
    });
  });

  it('pagos aprobados en dos partes: la fecha es la del que completa el canon (tarde)', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PAGADO', CANON)];
    const pagos = [
      pago('2027-02', '2027-02-03', 600_000), // antes de la fecha límite…
      pago('2027-02', '2027-02-09', 400_000), // …pero el que completa llega tarde
    ];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 1,
    });
  });

  it('pagos aprobados en dos partes, ambos a tiempo: el período es a tiempo', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PAGADO', CANON)];
    const pagos = [
      pago('2027-02', '2027-02-02', 600_000),
      pago('2027-02', '2027-02-05', 400_000),
    ];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 1,
      total: 1,
    });
  });

  it('ordena por fecha reportada aunque lleguen desordenados: el que completa es el último por fecha', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PAGADO', CANON)];
    // Llegan en orden inverso: primero el tardío y luego el temprano.
    const pagos = [
      pago('2027-02', '2027-02-08', 700_000),
      pago('2027-02', '2027-02-04', 300_000),
    ];
    // Por fecha: 300k (04/02) y luego 700k (08/02), que es el que completa → tarde.
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 1,
    });
  });

  it('con la misma fecha reportada, la fecha que cuenta es esa misma sin importar el orden de creación', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PAGADO', CANON)];
    const temprano = new Date('2027-02-04T10:00:00.000Z');
    const tarde = new Date('2027-02-04T11:00:00.000Z');
    // Misma fecha reportada: 600k se creó primero, 400k después; completa el segundo, el mismo día.
    const pagos = [
      pago('2027-02', '2027-02-05', 400_000, tarde),
      pago('2027-02', '2027-02-05', 600_000, temprano),
    ];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 1,
      total: 1,
    });
  });

  it('un solo pago por más del canon que llega tarde es tarde', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PAGADO', 1_200_000)];
    const pagos = [pago('2027-02', '2027-02-07', 1_200_000)];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 1,
    });
  });

  it('los pagos de otro período no cuentan para este', () => {
    const periodos = [periodo('2027-02', '2027-02-05', 'PAGADO', CANON)];
    const pagos = [
      pago('2027-01', '2027-01-01', 5_000_000), // otro mes: ignorado
      pago('2027-02', '2027-02-10'), // el de febrero llega tarde
    ];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 1,
    });
  });

  it('sin períodos: {0, 0}', () => {
    expect(puntualidad([], [], hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 0,
    });
  });

  it('sin períodos con fecha límite pasada: {0, 0}', () => {
    const periodos = [
      periodo('2027-03', '2027-03-15', 'PENDIENTE'),
      periodo('2027-04', '2027-04-05', 'PENDIENTE'),
    ];
    expect(puntualidad(periodos, [], hoyEnBogota())).toEqual({
      a_tiempo: 0,
      total: 0,
    });
  });

  it('mezcla: a tiempo, tarde, parcial, vencido y en revisión', () => {
    const periodos = [
      periodo('2026-10', '2026-10-05', 'PAGADO', CANON),
      periodo('2026-11', '2026-11-05', 'PAGADO', CANON),
      periodo('2026-12', '2026-12-05', 'PARCIAL', 300_000),
      periodo('2027-01', '2027-01-05', 'VENCIDO'),
      periodo('2027-02', '2027-02-05', 'EN_REVISION'),
      periodo('2027-03', '2027-03-15', 'PENDIENTE'),
    ];
    const pagos = [
      pago('2026-10', '2026-10-05'),
      pago('2026-11', '2026-11-20'),
      pago('2026-12', '2026-12-01', 300_000),
    ];
    expect(puntualidad(periodos, pagos, hoyEnBogota())).toEqual({
      a_tiempo: 1,
      total: 4,
    });
  });
});
