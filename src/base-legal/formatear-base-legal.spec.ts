import { EntradaBaseLegal } from './base-legal.tipos';
import { formatearBaseLegalParaModelo } from './formatear-base-legal';

const ENTRADA_PRUEBA: EntradaBaseLegal = {
  id: 'entrada-ficticia',
  norma: 'Norma de prueba',
  articulo: 'C-3',
  titulo: 'Título inventado',
  resumen: 'Resumen inventado, no es contenido normativo real.',
  visiblePara: ['ARRENDADOR'],
  etiquetas: ['ficticia', 'prueba'],
  fuenteUrl: 'https://ejemplo.test/fuente-ficticia',
  fechaVerificacion: '2025-02-03',
  estado: 'VERIFICADA',
};

describe('formatearBaseLegalParaModelo', () => {
  it('formatea cada campo en el orden y formato acordados', () => {
    expect(formatearBaseLegalParaModelo([ENTRADA_PRUEBA])).toBe(
      '[entrada-ficticia] Norma de prueba, art. C-3 — Título inventado\n' +
        'Resumen inventado, no es contenido normativo real.\n' +
        'Fuente: https://ejemplo.test/fuente-ficticia (verificada 2025-02-03)',
    );
  });

  it('separa bloques con una línea en blanco', () => {
    expect(
      formatearBaseLegalParaModelo([
        ENTRADA_PRUEBA,
        { ...ENTRADA_PRUEBA, id: 'otra-ficticia' },
      ]),
    ).toContain('\n\n[otra-ficticia]');
  });

  it('devuelve una cadena vacía para una lista vacía', () => {
    expect(formatearBaseLegalParaModelo([])).toBe('');
  });
});
