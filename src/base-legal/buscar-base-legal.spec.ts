import { EntradaBaseLegal, RolBaseLegal } from './base-legal.tipos';
import { buscarBaseLegal } from './buscar-base-legal';

function entradaPrueba(
  id: string,
  cambios: Partial<EntradaBaseLegal> = {},
): EntradaBaseLegal {
  return {
    id,
    norma: 'Norma de prueba',
    articulo: 'B-2',
    titulo: 'Texto inventado sin coincidencias',
    resumen: 'Resumen inventado de prueba sin coincidencias.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: ['marca', 'ficticia'],
    fuenteUrl: 'https://ejemplo.test/prueba',
    fechaVerificacion: '2025-05-10',
    estado: 'VERIFICADA',
    ...cambios,
  };
}

function opciones(
  entradas: readonly EntradaBaseLegal[],
  rol: RolBaseLegal = 'ARRENDADOR',
  limite?: number,
) {
  return { entradas, rol, limite };
}

describe('buscarBaseLegal', () => {
  it('normaliza mayúsculas y tildes para encontrar palabras exactas', () => {
    const entrada = entradaPrueba('arbol-azul', {
      titulo: 'Árbol azul ficticio',
      etiquetas: ['árbol', 'azul'],
    });

    expect(buscarBaseLegal('ÁRBOL', opciones([entrada]))).toEqual([entrada]);
  });

  it('filtra entradas por rol visible', () => {
    const arrendador = entradaPrueba('solo-arrendador', {
      visiblePara: ['ARRENDADOR'],
      etiquetas: ['clave', 'comun'],
    });
    const inquilino = entradaPrueba('solo-inquilino', {
      visiblePara: ['INQUILINO'],
      etiquetas: ['clave', 'comun'],
    });

    expect(
      buscarBaseLegal('clave', opciones([arrendador, inquilino], 'INQUILINO')),
    ).toEqual([inquilino]);
  });

  it('ignora entradas pendientes', () => {
    const pendiente = entradaPrueba('pendiente', {
      estado: 'PENDIENTE',
      etiquetas: ['coincide', 'exacto'],
    });

    expect(buscarBaseLegal('coincide', opciones([pendiente]))).toEqual([]);
  });

  it('devuelve una lista vacía si no hay coincidencias puntuables', () => {
    const entrada = entradaPrueba('sin-match');

    expect(buscarBaseLegal('inexistente', opciones([entrada]))).toEqual([]);
    expect(buscarBaseLegal('de la y', opciones([entrada]))).toEqual([]);
  });

  it('limita por defecto a tres resultados y nunca supera diez', () => {
    const entradas = Array.from({ length: 12 }, (_, indice) =>
      entradaPrueba(`coincidencia-${String(indice).padStart(2, '0')}`, {
        etiquetas: ['comun', 'prueba'],
      }),
    );

    expect(buscarBaseLegal('comun', opciones(entradas))).toHaveLength(3);
    expect(
      buscarBaseLegal('comun', opciones(entradas, 'ARRENDADOR', 11)),
    ).toHaveLength(10);
    expect(
      buscarBaseLegal('comun', opciones(entradas, 'ARRENDADOR', 2)),
    ).toHaveLength(2);
  });

  it('ordena por puntaje descendente y desempata por id ascendente', () => {
    const resumen = entradaPrueba('resumen', {
      resumen: 'palabra única dentro del resumen',
    });
    const titulo = entradaPrueba('titulo', {
      titulo: 'Palabra en el título',
    });
    const empateZ = entradaPrueba('zeta', { etiquetas: ['palabra', 'prueba'] });
    const empateA = entradaPrueba('alfa', { etiquetas: ['palabra', 'prueba'] });

    const resultado = buscarBaseLegal(
      'palabra palabra',
      opciones([resumen, titulo, empateZ, empateA], 'ARRENDADOR', 10),
    );

    expect(resultado.map((entrada) => entrada.id)).toEqual([
      'alfa',
      'zeta',
      'titulo',
      'resumen',
    ]);
    expect(buscarBaseLegal('palabra', opciones([empateZ, empateA]))).toEqual([
      empateA,
      empateZ,
    ]);
  });
});
