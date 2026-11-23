import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { resolverRol } from './resolver-rol';

function codigoDe(fn: () => unknown): { status: number; codigo?: string } {
  try {
    fn();
  } catch (e) {
    if (e instanceof BadRequestException || e instanceof ForbiddenException) {
      const cuerpo = e.getResponse() as { codigo?: string };
      return { status: e.getStatus(), codigo: cuerpo.codigo };
    }
    throw e;
  }
  throw new Error('debía fallar');
}

describe('resolverRol', () => {
  it('solo arrendadorId → ARRENDADOR; solo inquilinoId → INQUILINO', () => {
    expect(resolverRol({ arrendadorId: 'a1' })).toBe('ARRENDADOR');
    expect(resolverRol({ inquilinoId: 'i1' })).toBe('INQUILINO');
  });

  it('con un solo id, un rol que coincide con el token se acepta', () => {
    expect(resolverRol({ arrendadorId: 'a1' }, 'ARRENDADOR')).toBe(
      'ARRENDADOR',
    );
    expect(resolverRol({ inquilinoId: 'i1' }, 'INQUILINO')).toBe('INQUILINO');
  });

  it('con un solo id, un rol ajeno al token es 400 ROL_REQUERIDO', () => {
    expect(
      codigoDe(() => resolverRol({ arrendadorId: 'a1' }, 'INQUILINO')),
    ).toEqual({
      status: 400,
      codigo: 'ROL_REQUERIDO',
    });
    expect(
      codigoDe(() => resolverRol({ inquilinoId: 'i1' }, 'ARRENDADOR')),
    ).toEqual({
      status: 400,
      codigo: 'ROL_REQUERIDO',
    });
  });

  it('con ambos ids exige el rol: sin rol es 400 ROL_REQUERIDO; con rol, ese rol', () => {
    const ambos = { arrendadorId: 'a1', inquilinoId: 'i1' };
    expect(codigoDe(() => resolverRol(ambos))).toEqual({
      status: 400,
      codigo: 'ROL_REQUERIDO',
    });
    expect(resolverRol(ambos, 'ARRENDADOR')).toBe('ARRENDADOR');
    expect(resolverRol(ambos, 'INQUILINO')).toBe('INQUILINO');
  });

  it('sin ningún id es 403', () => {
    expect(codigoDe(() => resolverRol({})).status).toBe(403);
    expect(codigoDe(() => resolverRol({}, 'ARRENDADOR')).status).toBe(403);
  });

  it('los ids vacíos cuentan como ausentes', () => {
    expect(
      codigoDe(() => resolverRol({ arrendadorId: '', inquilinoId: '' })).status,
    ).toBe(403);
    expect(resolverRol({ arrendadorId: '', inquilinoId: 'i1' })).toBe(
      'INQUILINO',
    );
  });
});
