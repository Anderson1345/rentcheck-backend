import { EstadoPago } from '@prisma/client';
import { situacionDelPago } from './situacion-pago';

describe('situacionDelPago', () => {
  it.each([
    ['PENDIENTE', 'POR_CONFIRMAR'],
    ['APROBADO', 'CONFIRMADO'],
    ['RECHAZADO', 'NO_APROBADO'],
    ['REEMPLAZADO', 'REEMPLAZADO'],
    ['ANULADO', 'ANULADO'],
  ] as const)('%s sin desacuerdo: %s', (estado, situacion) => {
    expect(situacionDelPago(estado, false)).toBe(situacion);
  });

  it('con un desacuerdo abierto siempre es EN_DESACUERDO', () => {
    for (const estado of Object.values(EstadoPago)) {
      expect(situacionDelPago(estado, true)).toBe('EN_DESACUERDO');
    }
  });
});
