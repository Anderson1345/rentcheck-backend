import { EstadoContrato } from '@prisma/client';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';
import { evaluarProcedencia } from './procedencia-paz-y-salvo';

const HOY = new Date('2026-10-12T00:00:00Z');

function periodo(
  mes: number,
  estado: PeriodoEstadoCuenta['estado'],
  extra: Partial<PeriodoEstadoCuenta> = {},
): PeriodoEstadoCuenta {
  return {
    periodo: new Date(Date.UTC(2026, mes - 1, 1)),
    fecha_limite: new Date(Date.UTC(2026, mes - 1, 5)),
    canon_vigente_centavos: 100_000_000,
    monto_aprobado_centavos: estado === 'PAGADO' ? 100_000_000 : 0,
    estado,
    ...extra,
  };
}

describe('evaluarProcedencia del paz y salvo', () => {
  it('sin períodos (contrato que arranca hoy) procede', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.ACTIVO,
        periodos: [],
        hoy: HOY,
      }),
    ).toEqual({ procede: true });
  });

  it('todos pagados procede', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.ACTIVO,
        periodos: [periodo(8, 'PAGADO'), periodo(9, 'PAGADO')],
        hoy: HOY,
      }),
    ).toEqual({ procede: true });
  });

  it('un PENDIENTE con fecha límite de hoy o futura no bloquea', () => {
    const delMes = periodo(10, 'PENDIENTE', {
      fecha_limite: new Date('2026-10-12T00:00:00Z'), // hoy
    });
    const futuro = periodo(11, 'PENDIENTE', {
      fecha_limite: new Date('2026-11-05T00:00:00Z'),
    });
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.ACTIVO,
        periodos: [periodo(9, 'PAGADO'), delMes, futuro],
        hoy: HOY,
      }),
    ).toEqual({ procede: true });
  });

  it.each([
    EstadoContrato.ACTIVO,
    EstadoContrato.VENCIDO,
    EstadoContrato.TERMINADO_ANTICIPADAMENTE,
  ])('un contrato %s sin deuda procede', (estadoContrato) => {
    expect(
      evaluarProcedencia({
        estadoContrato,
        periodos: [periodo(9, 'PAGADO')],
        hoy: HOY,
      }),
    ).toEqual({ procede: true });
  });

  it.each([EstadoContrato.PROGRAMADO, EstadoContrato.CANCELADO])(
    'un contrato %s no procede (ESTADO_CONTRATO)',
    (estadoContrato) => {
      expect(
        evaluarProcedencia({ estadoContrato, periodos: [], hoy: HOY }),
      ).toEqual({ procede: false, motivo: 'ESTADO_CONTRATO' });
    },
  );

  it('el estado del contrato manda sobre la deuda', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.CANCELADO,
        periodos: [periodo(8, 'VENCIDO')],
        hoy: HOY,
      }),
    ).toEqual({ procede: false, motivo: 'ESTADO_CONTRATO' });
  });

  it('un VENCIDO es DEUDA_VENCIDA con cantidad y total en centavos', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.ACTIVO,
        periodos: [periodo(8, 'PAGADO'), periodo(9, 'VENCIDO')],
        hoy: HOY,
      }),
    ).toEqual({
      procede: false,
      motivo: 'DEUDA_VENCIDA',
      cantidad: 1,
      total_pendiente_centavos: 100_000_000,
    });
  });

  it('un PARCIAL cuenta solo lo que falta (canon menos lo aprobado)', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.ACTIVO,
        periodos: [
          periodo(9, 'PARCIAL', { monto_aprobado_centavos: 40_000_000 }),
        ],
        hoy: HOY,
      }),
    ).toEqual({
      procede: false,
      motivo: 'DEUDA_VENCIDA',
      cantidad: 1,
      total_pendiente_centavos: 60_000_000,
    });
  });

  it('un PENDIENTE con fecha límite anterior a hoy (el cron aún no lo marcó) es deuda vencida', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.ACTIVO,
        periodos: [
          periodo(10, 'PENDIENTE', {
            fecha_limite: new Date('2026-10-11T00:00:00Z'),
          }),
        ],
        hoy: HOY,
      }),
    ).toEqual({
      procede: false,
      motivo: 'DEUDA_VENCIDA',
      cantidad: 1,
      total_pendiente_centavos: 100_000_000,
    });
  });

  it('un EN_REVISION es PAGO_EN_REVISION', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.ACTIVO,
        periodos: [periodo(9, 'PAGADO'), periodo(10, 'EN_REVISION')],
        hoy: HOY,
      }),
    ).toEqual({ procede: false, motivo: 'PAGO_EN_REVISION' });
  });

  it('sin deuda: un efectivo por confirmar es PAGO_EN_REVISION y un desacuerdo abierto, DESACUERDO_ABIERTO', () => {
    const base = {
      estadoContrato: EstadoContrato.ACTIVO,
      periodos: [periodo(9, 'PAGADO')],
      hoy: HOY,
    };
    expect(evaluarProcedencia({ ...base, pagoPorConfirmar: true })).toEqual({
      procede: false,
      motivo: 'PAGO_EN_REVISION',
    });
    expect(evaluarProcedencia({ ...base, desacuerdoAbierto: true })).toEqual({
      procede: false,
      motivo: 'DESACUERDO_ABIERTO',
    });
    expect(evaluarProcedencia(base)).toEqual({ procede: true });
  });

  it('con deuda y revisión a la vez manda la deuda, y suma VENCIDO, PARCIAL y PENDIENTE vencido', () => {
    expect(
      evaluarProcedencia({
        estadoContrato: EstadoContrato.VENCIDO,
        periodos: [
          periodo(6, 'VENCIDO'),
          periodo(7, 'PARCIAL', { monto_aprobado_centavos: 25_000_000 }),
          periodo(8, 'EN_REVISION'),
          periodo(9, 'PENDIENTE', {
            fecha_limite: new Date('2026-10-01T00:00:00Z'),
          }),
          periodo(10, 'PAGADO'),
        ],
        hoy: HOY,
      }),
    ).toEqual({
      procede: false,
      motivo: 'DEUDA_VENCIDA',
      cantidad: 3,
      total_pendiente_centavos: 100_000_000 + 75_000_000 + 100_000_000,
    });
  });
});
