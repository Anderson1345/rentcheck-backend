import { gruposDelPazYSalvo, mesesEnTexto } from './grupos.util';

const mes = (texto: string) => new Date(`${texto}-01T00:00:00Z`);

describe('grupos del paz y salvo completo (BK1 F13)', () => {
  it('junta los meses seguidos', () => {
    expect(mesesEnTexto(['2029-12', '2030-01', '2030-02', '2030-04'])).toBe(
      'de diciembre de 2029 a febrero de 2030 y abril de 2030',
    );
    expect(mesesEnTexto(['2030-01'])).toBe('enero de 2030');
    expect(mesesEnTexto([])).toBe('');
  });

  it('un mes solo tiene respaldo si todo lo de ese mes lo tiene', () => {
    const { con_respaldo, sin_comprobar } = gruposDelPazYSalvo({
      mesesPagados: [mes('2030-02'), mes('2030-01')],
      servicios: [
        { servicio: 'LUZ', mes: mes('2030-01'), con_respaldo: true },
        { servicio: 'LUZ', mes: mes('2030-02'), con_respaldo: true },
        { servicio: 'LUZ', mes: mes('2030-02'), con_respaldo: false },
        { servicio: 'AGUA', mes: mes('2030-01'), con_respaldo: false },
      ],
    });
    expect(con_respaldo).toEqual([
      {
        concepto: 'ARRIENDO',
        meses: ['2030-01', '2030-02'],
        texto: 'Arriendo: de enero de 2030 a febrero de 2030.',
      },
      { concepto: 'LUZ', meses: ['2030-01'], texto: 'Luz: enero de 2030.' },
    ]);
    expect(sin_comprobar.map((r) => [r.concepto, r.meses])).toEqual([
      ['AGUA', ['2030-01']],
      ['LUZ', ['2030-02']],
      ['EMPRESAS_DE_SERVICIOS', []],
      ['DEPOSITO', []],
    ]);
  });

  it('lo que nunca se comprueba está siempre, aunque no haya nada más', () => {
    const { con_respaldo, sin_comprobar } = gruposDelPazYSalvo({
      mesesPagados: [],
      servicios: [],
    });
    expect(con_respaldo).toEqual([]);
    expect(sin_comprobar).toHaveLength(2);
  });
});
