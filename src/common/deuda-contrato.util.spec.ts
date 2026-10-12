import { EstadoContrato } from '@prisma/client';
import { PeriodoEstadoCuenta } from './estado-cuenta.util';
import { recaudoVisible, resumirDeuda } from './deuda-contrato.util';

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
