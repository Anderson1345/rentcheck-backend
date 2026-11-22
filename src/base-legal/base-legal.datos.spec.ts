import { ENTRADAS_BASE_LEGAL } from './base-legal.datos';
import { validarEntradasBaseLegal } from './validar-base-legal';

describe('ENTRADAS_BASE_LEGAL', () => {
  it('pasa la validación de integridad (la lista inicial está vacía)', () => {
    expect(ENTRADAS_BASE_LEGAL).toEqual([]);
    expect(() => validarEntradasBaseLegal(ENTRADAS_BASE_LEGAL)).not.toThrow();
  });
});
