import {
  etiquetasDistintas,
  MAXIMO_ETIQUETA,
  mesEnTexto,
  ocultarDatosPersonales,
  primerNombre,
  recortarEtiqueta,
} from './etiquetas';

describe('etiquetas de los botones', () => {
  it('recorta a 40 caracteres sin partir una palabra', () => {
    const corta = 'Cuenta de Andrés · Apto 302';
    expect(recortarEtiqueta(corta)).toBe(corta);
    const larga = recortarEtiqueta(
      'Cuenta de Maximiliano · Torre Norte Apartamento Duplex',
    );
    expect(larga.length).toBeLessThanOrEqual(MAXIMO_ETIQUETA);
    expect(larga).toBe('Cuenta de Maximiliano · Torre Norte…');
    expect(recortarEtiqueta('x'.repeat(60))).toHaveLength(MAXIMO_ETIQUETA);
  });

  it('no deja un separador colgando al recortar', () => {
    expect(
      recortarEtiqueta('Cuenta de Maximiliano Bartolomeo · Supercalifragilis'),
    ).toBe('Cuenta de Maximiliano Bartolomeo…');
  });

  it('no parte un emoji ni otro par sustituto', () => {
    const r = recortarEtiqueta('🏠'.repeat(30));
    expect(r.length).toBeLessThanOrEqual(MAXIMO_ETIQUETA);
    expect(r).toBe(`${'🏠'.repeat(19)}…`);
  });

  it('quita cédula, teléfono y correo, pero deja el número de la unidad', () => {
    for (const dato of [
      'ana@correo.com',
      '1032456789',
      '52.123.456',
      '300 123 4567',
      '+57 300-123-4567',
      '+573001234567',
      '(601) 234 5678',
    ]) {
      const limpio = ocultarDatosPersonales(`Ana ${dato} Apto 302`);
      expect(limpio).not.toContain(dato);
      expect(limpio).toBe('Ana Apto 302');
    }
    expect(ocultarDatosPersonales('Torre 2 Apto 302-1204')).toBe(
      'Torre 2 Apto 302-1204',
    );
  });

  it('primerNombre: solo el primero; null si no hay nada', () => {
    expect(primerNombre('Andrés Felipe Gómez')).toBe('Andrés');
    expect(primerNombre('  ')).toBeNull();
    expect(primerNombre(null)).toBeNull();
    expect(primerNombre('3001234567')).toBeNull();
  });

  it('mesEnTexto', () => {
    expect(mesEnTexto('2026-11-01')).toBe('noviembre');
    expect(mesEnTexto('2026-11-01', true)).toBe('noviembre de 2026');
    expect(mesEnTexto(null)).toBeNull();
  });

  it('si dos quedan iguales usa la variante que las distingue; las que no chocan no cambian', () => {
    expect(
      etiquetasDistintas([
        ['Recibo de noviembre', 'Recibo de noviembre de 2025'],
        ['Recibo de noviembre', 'Recibo de noviembre de 2026'],
        ['Recibo de mayo', 'Recibo de mayo de 2026'],
      ]),
    ).toEqual([
      'Recibo de noviembre de 2025',
      'Recibo de noviembre de 2026',
      'Recibo de mayo',
    ]);
  });

  it('si ninguna variante las distingue, numera, sin pasar de 40', () => {
    const r = etiquetasDistintas([
      ['Cuenta de Ana · Unidad principal'],
      ['Cuenta de Ana · Unidad principal'],
      ['a'.repeat(50)],
      ['a'.repeat(50)],
    ]);
    expect(new Set(r).size).toBe(4);
    expect(r[1]).toBe('Cuenta de Ana · Unidad principal (2)');
    for (const e of r) expect(e.length).toBeLessThanOrEqual(MAXIMO_ETIQUETA);
  });
});
