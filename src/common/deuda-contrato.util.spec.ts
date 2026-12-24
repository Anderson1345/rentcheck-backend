import { EstadoContrato } from '@prisma/client';
import { PeriodoEstadoCuenta } from './estado-cuenta.util';
import {
  type ContratoParaCuenta,
  proximoPeriodoPorPagar,
  recaudoVisible,
  resumirDeuda,
} from './deuda-contrato.util';

const periodo = (
  estado: PeriodoEstadoCuenta['estado'],
  canon = 1_000_000,
  aprobado = 0,
): PeriodoEstadoCuenta => ({
  periodo: new Date(Date.UTC(2027, 0, 1)),
  fecha_limite: new Date(Date.UTC(2027, 0, 5)),
  canon_vigente_centavos: canon,
  monto_aprobado_centavos: aprobado,
  estado,
});

describe('resumirDeuda', () => {
  it('cuenta como vencidos los VENCIDO y los PARCIAL, igual que el panel ACTIVO', () => {
    const resumen = resumirDeuda([
      periodo('PAGADO', 1_000_000, 1_000_000),
      periodo('VENCIDO', 1_000_000, 0),
      periodo('PARCIAL', 1_000_000, 400_000),
      periodo('EN_REVISION'),
      periodo('PENDIENTE'),
    ]);
    expect(resumen.vencidos.map((p) => p.estado)).toEqual([
      'VENCIDO',
      'PARCIAL',
    ]);
    expect(resumen.cantidad).toBe(2);
    expect(resumen.total_pendiente_centavos).toBe(1_000_000 + 600_000);
  });

  it('sin deuda: lista vacía y totales en cero', () => {
    expect(resumirDeuda([periodo('PAGADO', 1, 1)])).toEqual({
      vencidos: [],
      cantidad: 0,
      total_pendiente_centavos: 0,
    });
  });

  it('un pago aprobado de más no resta deuda de otros períodos', () => {
    expect(
      resumirDeuda([
        periodo('VENCIDO', 1_000_000, 0),
        periodo('PARCIAL', 500_000, 900_000),
      ]).total_pendiente_centavos,
    ).toBe(1_000_000);
  });
});

describe('recaudoVisible (regla 11 ampliada en P1-B1)', () => {
  it.each<[EstadoContrato, number, boolean]>([
    [EstadoContrato.ACTIVO, 0, true],
    [EstadoContrato.ACTIVO, 3, true],
    [EstadoContrato.VENCIDO, 1, true],
    [EstadoContrato.VENCIDO, 0, false],
    [EstadoContrato.TERMINADO_ANTICIPADAMENTE, 2, true],
    [EstadoContrato.TERMINADO_ANTICIPADAMENTE, 0, false],
    [EstadoContrato.PROGRAMADO, 0, false],
    [EstadoContrato.PROGRAMADO, 5, false],
    [EstadoContrato.CANCELADO, 5, false],
  ])('%s con %i vencidos → visible: %s', (estado, vencidos, esperado) => {
    expect(recaudoVisible(estado, vencidos)).toBe(esperado);
  });
});

describe('proximoPeriodoPorPagar', () => {
  const dia = (t: string) => new Date(`${t}T00:00:00Z`);
  const contrato = (extra: Partial<ContratoParaCuenta> = {}) => ({
    estado: EstadoContrato.ACTIVO,
    fecha_inicio: dia('2027-01-10'),
    fecha_fin: dia('2027-06-09'),
    dia_pago: 31,
    canon_centavos: 100,
    cuentas_desde: null,
    terminacionAnticipadaConfirmadaEn: null,
    terminacion_fecha_efectiva: null,
    incrementos_ipc: [],
    pagos: [],
    ...extra,
  });
  const limite = (c: ContratoParaCuenta, hoy: string) =>
    proximoPeriodoPorPagar(c, dia(hoy))
      ?.fecha_limite.toISOString()
      .slice(0, 10);
  const pagado = (...meses: string[]) => ({
    pagos: meses.map((m) => ({
      periodo: dia(`${m}-01`),
      estado: 'APROBADO' as const,
      monto_centavos: 100,
      medio: null,
      concepto: 'CANON' as const,
    })),
  });

  it('el del mes si no ha vencido (también el mismo día límite); lo vencido no es "próximo"', () => {
    expect(limite(contrato(), '2027-01-20')).toBe('2027-01-31');
    expect(limite(contrato(), '2027-01-31')).toBe('2027-01-31');
    expect(limite(contrato(), '2027-02-01')).toBe('2027-02-28');
  });

  it('si ya está pagado, el siguiente; con el canon del incremento que le toca', () => {
    expect(limite(contrato(pagado('2027-01', '2027-02')), '2027-01-20')).toBe(
      '2027-03-31',
    );
    const c = contrato({
      ...pagado('2027-01'),
      canon_centavos: 150,
      cuentas_desde: null,
      incrementos_ipc: [
        {
          fecha_aplicacion: dia('2027-02-15'),
          canon_anterior_centavos: 100,
          canon_nuevo_centavos: 150,
        },
      ],
    });
    expect(
      proximoPeriodoPorPagar(c, dia('2027-01-20'))?.canon_vigente_centavos,
    ).toBe(150);
  });

  it('null cuando ya no quedan períodos o el contrato está cerrado', () => {
    const todos = pagado('2027-01', '2027-02', '2027-03', '2027-04', '2027-05');
    expect(limite(contrato(todos), '2027-05-20')).toBeUndefined();
    expect(
      proximoPeriodoPorPagar(
        contrato({ estado: EstadoContrato.VENCIDO }),
        dia('2027-01-20'),
      ),
    ).toBeNull();
  });
});
