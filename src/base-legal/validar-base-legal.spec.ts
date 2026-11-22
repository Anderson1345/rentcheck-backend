import { EntradaBaseLegal } from './base-legal.tipos';
import { validarEntradasBaseLegal } from './validar-base-legal';

function entradaValida(
  cambios: Partial<EntradaBaseLegal> = {},
): EntradaBaseLegal {
  return {
    id: 'regla-inventada',
    norma: 'Norma de prueba',
    articulo: 'A-1',
    titulo: 'Título inventado de prueba',
    resumen:
      'Texto inventado para probar el validador; no describe una norma real.',
    visiblePara: ['ARRENDADOR'],
    etiquetas: ['prueba', 'inventada'],
    fuenteUrl: 'https://ejemplo.test/fuente-ficticia',
    fechaVerificacion: '2025-04-15',
    estado: 'VERIFICADA',
    ...cambios,
  };
}

describe('validarEntradasBaseLegal', () => {
  it('acepta una entrada válida', () => {
    expect(() =>
      validarEntradasBaseLegal([entradaValida()], '2025-04-15'),
    ).not.toThrow();
  });

  it('rechaza ids repetidos y formatos distintos de kebab-case', () => {
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida(), entradaValida()],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*id/);
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ id: 'Regla Inventada' })],
        '2025-04-15',
      ),
    ).toThrow(/Regla Inventada.*id.*kebab-case/);
  });

  it.each([
    { campo: 'norma', entrada: entradaValida({ norma: ' ' }) },
    { campo: 'articulo', entrada: entradaValida({ articulo: '' }) },
    { campo: 'titulo', entrada: entradaValida({ titulo: '' }) },
    { campo: 'resumen', entrada: entradaValida({ resumen: ' ' }) },
    { campo: 'fuenteUrl', entrada: entradaValida({ fuenteUrl: '' }) },
  ])('rechaza el campo de texto vacío $campo', ({ campo, entrada }) => {
    expect(() => validarEntradasBaseLegal([entrada], '2025-04-15')).toThrow(
      new RegExp(`regla-inventada.*${campo}.*vacío`),
    );
  });

  it('rechaza resúmenes de más de 600 caracteres', () => {
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ resumen: 'x'.repeat(601) })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*resumen/);
  });

  it('rechaza audiencias vacías o duplicadas', () => {
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ visiblePara: [] })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*visiblePara.*vacío/);
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ visiblePara: ['INQUILINO', 'INQUILINO'] })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*duplicados.*visiblePara/);
  });

  it('rechaza etiquetas insuficientes, vacías o duplicadas', () => {
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ etiquetas: [] })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*etiquetas/);
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ etiquetas: ['prueba', 'prueba'] })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*duplicados.*etiquetas/);
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ etiquetas: ['prueba', ' '] })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*etiqueta vacía.*etiquetas/);
  });

  it('exige URL parseable con protocolo HTTPS', () => {
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ fuenteUrl: 'http://ejemplo.test/fuente' })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*HTTPS.*fuenteUrl/);
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ fuenteUrl: 'https://%' })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*URL no parseable.*fuenteUrl/);
  });

  it('rechaza fechas con formato o día de calendario inválidos', () => {
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ fechaVerificacion: '15-04-2025' })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*fechaVerificacion.*YYYY-MM-DD/);
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ fechaVerificacion: '2026-02-30' })],
        '2026-12-31',
      ),
    ).toThrow(/regla-inventada.*fechaVerificacion.*inválida/);
  });

  it('rechaza fechas futuras respecto de la fecha de referencia', () => {
    expect(() =>
      validarEntradasBaseLegal(
        [entradaValida({ fechaVerificacion: '2025-04-16' })],
        '2025-04-15',
      ),
    ).toThrow(/regla-inventada.*fechaVerificacion.*futuro/);
  });

  it('rechaza roles y estados fuera de sus opciones válidas', () => {
    const rolInvalido = {
      ...entradaValida(),
      visiblePara: ['VISITANTE'],
    } as unknown as EntradaBaseLegal;
    expect(() => validarEntradasBaseLegal([rolInvalido], '2025-04-15')).toThrow(
      /regla-inventada.*rol inválido.*visiblePara/,
    );
    const estadoInvalido = {
      ...entradaValida(),
      estado: 'BORRADOR',
    } as unknown as EntradaBaseLegal;
    expect(() =>
      validarEntradasBaseLegal([estadoInvalido], '2025-04-15'),
    ).toThrow(/regla-inventada.*estado inválido.*estado/);
  });
});
