import {
  calcularEstadoCuenta,
  DatosContratoParaEstadoCuenta,
} from './estado-cuenta.util';

// B-92. Contexto 5.15: los períodos son mensuales y se generan desde la fecha de inicio hasta la fecha
// de fin; la fecha límite de cada uno es el día de pago de ese mes; el primero vence en el primer día de
// pago igual o posterior al inicio. Un día de pago posterior a la fecha de fin no es de este contrato:
// no genera un período (antes generaba uno extra, con la fecha límite recortada al fin: un contrato de
// 12 meses mostraba 13 períodos y quedaba en mora aunque estuviera pagado).
const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
const LEJOS = dia('2030-01-01'); // "hoy" posterior a todo, para ver todos los períodos

const contrato = (
  inicio: string,
  fin: string,
  diaPago = 5,
): DatosContratoParaEstadoCuenta => ({
  fecha_inicio: dia(inicio),
  fecha_fin: dia(fin),
  dia_pago: diaPago,
  canon_centavos: 1_000_000,
  cuentas_desde: null,
});

const limites = (c: DatosContratoParaEstadoCuenta) =>
  calcularEstadoCuenta(c, [], [], LEJOS).map((p) =>
    p.fecha_limite.toISOString().slice(0, 10),
  );
const meses = (c: DatosContratoParaEstadoCuenta) =>
  calcularEstadoCuenta(c, [], [], LEJOS).map((p) =>
    p.periodo.toISOString().slice(0, 7),
  );

describe('períodos hasta la fecha de fin (B-92, Contexto 5.15)', () => {
  it('contrato de 12 meses que inicia el 20/09 con día de pago 5: 12 períodos, del 05/10 al 05/09', () => {
    const c = contrato('2026-09-20', '2027-09-19');
    expect(limites(c)).toEqual([
      '2026-10-05',
      '2026-11-05',
      '2026-12-05',
      '2027-01-05',
      '2027-02-05',
      '2027-03-05',
      '2027-04-05',
      '2027-05-05',
      '2027-06-05',
      '2027-07-05',
      '2027-08-05',
      '2027-09-05',
    ]);
    expect(meses(c)[0]).toBe('2026-10');
    expect(meses(c)[11]).toBe('2027-09');
  });

  it('el primer período sigue venciendo el primer día de pago igual o posterior al inicio (D-3)', () => {
    expect(limites(contrato('2026-09-20', '2027-09-19'))[0]).toBe('2026-10-05');
    expect(limites(contrato('2026-09-05', '2027-09-04'))[0]).toBe('2026-09-05');
    expect(limites(contrato('2026-09-01', '2027-08-31'))[0]).toBe('2026-09-05');
  });

  it('contrato de 12 meses que inicia el día 1: 12 períodos, no 13', () => {
    const c = contrato('2026-09-01', '2027-08-31');
    expect(limites(c)).toHaveLength(12);
    expect(limites(c)[11]).toBe('2027-08-05');
  });

  it('un día de pago que cae exactamente en la fecha de fin sí genera su período (inclusive)', () => {
    const c = contrato('2026-09-01', '2027-08-05');
    expect(limites(c)).toHaveLength(12);
    expect(limites(c)[11]).toBe('2027-08-05');
  });

  it('un día de pago que cae un día después de la fecha de fin no genera período', () => {
    const c = contrato('2026-09-01', '2027-08-04');
    expect(limites(c)).toHaveLength(11);
    expect(limites(c)[10]).toBe('2027-07-05');
  });

  it('fecha de fin a mitad de mes: el último período es el del último día de pago, sin período posterior', () => {
    const c = contrato('2026-01-05', '2026-11-15');
    const lista = limites(c);
    expect(lista).toHaveLength(11);
    expect(lista[lista.length - 1]).toBe('2026-11-05');
    expect(meses(c)[meses(c).length - 1]).toBe('2026-11');
  });

  it('ningún período tiene una fecha límite posterior a la fecha de fin ni un mes posterior a ella', () => {
    for (const [inicio, fin, diaPago] of [
      ['2026-09-20', '2027-09-19', 5],
      ['2026-03-31', '2027-03-30', 31],
      ['2026-01-31', '2026-12-30', 30],
      ['2026-12-10', '2027-12-09', 15],
    ] as const) {
      const c = contrato(inicio, fin, diaPago);
      for (const periodo of calcularEstadoCuenta(c, [], [], LEJOS)) {
        expect(periodo.fecha_limite.getTime()).toBeLessThanOrEqual(
          c.fecha_fin.getTime(),
        );
        expect(periodo.periodo.getTime()).toBeLessThanOrEqual(
          c.fecha_fin.getTime(),
        );
      }
    }
  });

  it('un contrato más corto que su primer día de pago conserva un único período que vence en la fecha de fin', () => {
    const c = contrato('2026-09-20', '2026-10-03');
    expect(limites(c)).toEqual(['2026-10-03']);
  });

  it('un contrato terminado anticipadamente (fecha de fin = fecha efectiva) no genera el período del mes siguiente', () => {
    // Termina el 15/07: el día de pago de julio (05/07) cuenta; el de agosto (05/08) ya no.
    const c = contrato('2026-04-01', '2026-07-15');
    expect(limites(c)).toEqual([
      '2026-04-05',
      '2026-05-05',
      '2026-06-05',
      '2026-07-05',
    ]);
  });

  it('un contrato recién pagado por completo no queda en mora por un período fantasma al final', () => {
    const c = contrato('2026-09-20', '2027-09-19');
    const pagos = calcularEstadoCuenta(c, [], [], LEJOS).map((p) => ({
      periodo: p.periodo,
      estado: 'APROBADO' as const,
      monto_centavos: p.canon_vigente_centavos,
      medio: null,
      concepto: 'CANON' as const,
    }));
    const periodos = calcularEstadoCuenta(c, [], pagos, LEJOS);
    expect(periodos).toHaveLength(12);
    expect(periodos.every((p) => p.estado === 'PAGADO')).toBe(true);
  });

  it('no genera períodos después de "hoy" (sin cambios)', () => {
    const c = contrato('2026-09-20', '2027-09-19');
    const periodos = calcularEstadoCuenta(c, [], [], dia('2026-12-20'));
    expect(
      periodos.map((p) => p.fecha_limite.toISOString().slice(0, 10)),
    ).toEqual(['2026-10-05', '2026-11-05', '2026-12-05', '2027-01-05']);
  });
});
