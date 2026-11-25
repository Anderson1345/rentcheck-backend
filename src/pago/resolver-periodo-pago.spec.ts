import { BadRequestException, ConflictException } from '@nestjs/common';
import { EstadoContrato } from '@prisma/client';
import type {
  EstadoPeriodo,
  PeriodoEstadoCuenta,
} from '../common/estado-cuenta.util';
import {
  exigirContratoAdmitePagos,
  resolverPeriodoDePago,
} from './resolver-periodo-pago';

function periodo(
  anio: number,
  mes: number,
  estado: EstadoPeriodo,
): PeriodoEstadoCuenta {
  return {
    periodo: new Date(Date.UTC(anio, mes - 1, 1)),
    fecha_limite: new Date(Date.UTC(anio, mes - 1, 5)),
    canon_vigente_centavos: 100000,
    monto_aprobado_centavos: estado === 'PAGADO' ? 100000 : 0,
    estado,
  };
}

function codigoDe(accion: () => unknown): string | undefined {
  try {
    accion();
  } catch (error) {
    const respuesta = (
      error as { getResponse?: () => { codigo?: string } }
    ).getResponse?.();
    return respuesta?.codigo;
  }
  return undefined;
}

describe('resolverPeriodoDePago', () => {
  const periodos = [
    periodo(2026, 8, 'PAGADO'),
    periodo(2026, 9, 'VENCIDO'),
    periodo(2026, 10, 'PENDIENTE'),
  ];

  it('sin período pedido elige el no pagado más antiguo', () => {
    const elegido = resolverPeriodoDePago(
      periodos,
      undefined,
      EstadoContrato.ACTIVO,
    );
    expect(elegido.periodo.toISOString().slice(0, 7)).toBe('2026-09');
  });

  it('con período pedido, cualquier día del mes sirve', () => {
    const elegido = resolverPeriodoDePago(
      periodos,
      new Date(Date.UTC(2026, 9, 17)),
      EstadoContrato.ACTIVO,
    );
    expect(elegido.periodo.toISOString().slice(0, 7)).toBe('2026-10');
  });

  it('un período que no es del contrato es 400 PERIODO_INVALIDO', () => {
    const accion = () =>
      resolverPeriodoDePago(
        periodos,
        new Date(Date.UTC(2030, 0, 1)),
        EstadoContrato.ACTIVO,
      );
    expect(accion).toThrow(BadRequestException);
    expect(codigoDe(accion)).toBe('PERIODO_INVALIDO');
  });

  it('un período ya pagado es 409 PERIODO_YA_PAGADO', () => {
    const accion = () =>
      resolverPeriodoDePago(
        periodos,
        new Date(Date.UTC(2026, 7, 1)),
        EstadoContrato.ACTIVO,
      );
    expect(accion).toThrow(ConflictException);
    expect(codigoDe(accion)).toBe('PERIODO_YA_PAGADO');
  });

  it('todo pagado y sin período pedido es 409 SIN_PERIODOS_PENDIENTES', () => {
    const accion = () =>
      resolverPeriodoDePago(
        [periodo(2026, 8, 'PAGADO')],
        undefined,
        EstadoContrato.ACTIVO,
      );
    expect(codigoDe(accion)).toBe('SIN_PERIODOS_PENDIENTES');
  });

  it('B-38: con el contrato vencido solo vale un período explícito VENCIDO o PARCIAL', () => {
    const sinPedir = () =>
      resolverPeriodoDePago(periodos, undefined, EstadoContrato.VENCIDO);
    expect(codigoDe(sinPedir)).toBe('CONTRATO_NO_ACTIVO');

    const pendiente = () =>
      resolverPeriodoDePago(
        periodos,
        new Date(Date.UTC(2026, 9, 1)),
        EstadoContrato.VENCIDO,
      );
    expect(codigoDe(pendiente)).toBe('CONTRATO_NO_ACTIVO');

    const vencido = resolverPeriodoDePago(
      periodos,
      new Date(Date.UTC(2026, 8, 1)),
      EstadoContrato.VENCIDO,
    );
    expect(vencido.estado).toBe('VENCIDO');
  });
});

describe('exigirContratoAdmitePagos', () => {
  const inicio = new Date(Date.UTC(2027, 0, 15));

  it('PROGRAMADO y CANCELADO son 409 CONTRATO_NO_ACTIVO con su mensaje', () => {
    for (const estado of [
      EstadoContrato.PROGRAMADO,
      EstadoContrato.CANCELADO,
    ]) {
      const accion = () =>
        exigirContratoAdmitePagos({ estado, fecha_inicio: inicio });
      expect(accion).toThrow(ConflictException);
      expect(codigoDe(accion)).toBe('CONTRATO_NO_ACTIVO');
    }
    let mensaje = '';
    try {
      exigirContratoAdmitePagos({
        estado: EstadoContrato.PROGRAMADO,
        fecha_inicio: inicio,
      });
    } catch (error) {
      mensaje = (
        error as { getResponse: () => { mensaje: string } }
      ).getResponse().mensaje;
    }
    expect(mensaje).toMatch(/empieza el 2027-01-15/);
  });

  it('ACTIVO, VENCIDO y los demás pasan', () => {
    for (const estado of [
      EstadoContrato.ACTIVO,
      EstadoContrato.VENCIDO,
      EstadoContrato.PROXIMO_A_VENCER,
      EstadoContrato.TERMINADO_ANTICIPADAMENTE,
    ]) {
      expect(() =>
        exigirContratoAdmitePagos({ estado, fecha_inicio: inicio }),
      ).not.toThrow();
    }
  });
});
