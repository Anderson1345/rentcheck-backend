import { ENTRADAS_BASE_LEGAL } from './base-legal.datos';
import { buscarBaseLegal } from './buscar-base-legal';
import { formatearBaseLegalParaModelo } from './formatear-base-legal';
import { validarEntradasBaseLegal } from './validar-base-legal';

describe('ENTRADAS_BASE_LEGAL', () => {
  it('(a) valida la integridad de las entradas reales', () => {
    expect(() => validarEntradasBaseLegal(ENTRADAS_BASE_LEGAL)).not.toThrow();
  });

  it('(b) contiene exactamente nueve ids únicos', () => {
    const ids = ENTRADAS_BASE_LEGAL.map((entrada) => entrada.id);

    expect(ENTRADAS_BASE_LEGAL).toHaveLength(9);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('(c) marca todas las entradas como verificadas', () => {
    expect(
      ENTRADAS_BASE_LEGAL.every((entrada) => entrada.estado === 'VERIFICADA'),
    ).toBe(true);
  });

  it('(d) oculta el tope del canon al rol inquilino', () => {
    const resultados = buscarBaseLegal('tope legal del canon', {
      rol: 'INQUILINO',
    });

    expect(resultados.map((entrada) => entrada.id)).not.toContain(
      'ley820-art18-tope-canon',
    );
  });

  it('(e) devuelve primero el tope del canon para el rol arrendador', () => {
    const resultados = buscarBaseLegal('tope del canon', {
      rol: 'ARRENDADOR',
    });

    expect(resultados[0]?.id).toBe('ley820-art18-tope-canon');
  });

  it('(f) encuentra terminación del inquilino con una consulta de preaviso', () => {
    const resultados = buscarBaseLegal(
      'cuántos meses de preaviso necesito para irme',
      { rol: 'INQUILINO' },
    );
    const ids = resultados.map((entrada) => entrada.id);

    expect(ids).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^ley820-art24-num[45]-terminacion-(anticipada-inquilino|vencimiento-inquilino)$/,
        ),
      ]),
    );
  });

  it('(g) encuentra primero el reajuste al buscar por canon e IPC', () => {
    const resultados = buscarBaseLegal('aumentar el canon con el IPC', {
      rol: 'ARRENDADOR',
    });

    expect(resultados[0]?.id).toBe('ley820-art20-reajuste');
  });

  it('(h) no devuelve coincidencias para consultas sin relación', () => {
    expect(buscarBaseLegal('receta de arepas', { rol: 'ARRENDADOR' })).toEqual(
      [],
    );
    expect(buscarBaseLegal('receta de arepas', { rol: 'INQUILINO' })).toEqual(
      [],
    );
  });

  it('(i) formatea un resultado real con norma y fuente', () => {
    const resultado = buscarBaseLegal('tope del canon', {
      rol: 'ARRENDADOR',
    });
    const texto = formatearBaseLegalParaModelo(resultado);

    expect(texto).toContain('Ley 820 de 2003, art.');
    expect(texto).toContain(
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    );
  });
});
