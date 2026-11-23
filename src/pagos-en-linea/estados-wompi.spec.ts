import { clasificarEstadoWompi } from './estados-wompi';

describe('clasificarEstadoWompi', () => {
  it.each([
    ['APPROVED', { estado: 'APPROVED', final: true, aprobado: true }],
    ['DECLINED', { estado: 'DECLINED', final: true, aprobado: false }],
    ['VOIDED', { estado: 'VOIDED', final: true, aprobado: false }],
    ['ERROR', { estado: 'ERROR', final: true, aprobado: false }],
    ['PENDING', { estado: 'PENDING', final: false, aprobado: false }],
  ])('clasifica %s', (status, esperado) => {
    expect(clasificarEstadoWompi(status)).toEqual(esperado);
  });

  it.each([undefined, null, 1, 'approved', '', {}, []])(
    'clasifica como desconocido el valor %s',
    (status) => {
      expect(clasificarEstadoWompi(status)).toEqual({
        estado: 'DESCONOCIDO',
        final: false,
        aprobado: false,
      });
    },
  );
});
