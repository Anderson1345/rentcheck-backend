import {
  MARCA_DATO,
  ocultarDatosDelMensaje,
  soloLoDicho,
} from './conversacion';

describe('ocultarDatosDelMensaje', () => {
  it.each([
    ['Laura, cédula 52123456, por 1.200.000', '52123456'],
    ['Laura cc 52.123.456 por 1.200.000', '52.123.456'],
    ['Laura C.C. 19.234.567 por 1.200.000', '19.234.567'],
    ['la cédula de Laura es 19234567 y paga 1.200.000', '19234567'],
    ['Laura 1032456789 por 1.200.000', '1032456789'],
    ['Laura 52123456 por 1.200.000', '52123456'],
    ['su celular es 300 123 4567, 1.200.000', '300 123 4567'],
    ['tel: +57 3001234567 por 1.200.000', '3001234567'],
    ['llama al 300-123-4567 por 1.200.000', '300-123-4567'],
    ['ana.perez@correo.com por 1.200.000', 'ana.perez@correo.com'],
  ])('%s', (texto, dato) => {
    const limpio = ocultarDatosDelMensaje(texto);
    expect(limpio).not.toContain(dato);
    expect(limpio).toContain(MARCA_DATO);
    expect(limpio).toContain('1.200.000');
  });

  it.each([
    'Arriéndale el 302 a Laura por 1.200.000 desde el 1 de enero, un año, paga el 5',
    'por 1200000 desde 2027-01-01',
    'no tengo su teléfono, canon 1200000',
    'no tengo su cédula y paga 1200000',
    'el edificio vale $450.000.000 o 450.000.000 pesos o 450 millones',
    'el contrato 11111111-1111-4111-8111-111111111111',
    'dos líneas\ny un salto',
    'documento del 2027-01-05',
  ])('no toca «%s»', (texto) => {
    expect(ocultarDatosDelMensaje(texto)).toBe(texto);
  });
});

describe('soloLoDicho: el modelo no agrega palabras', () => {
  it('conserva solo lo que la persona escribió', () => {
    expect(soloLoDicho('Laura Gómez', ['a laura por'])).toBe('Laura');
    expect(soloLoDicho('Laura Gomez', ['a Laura Gómez'])).toBe('Laura Gomez');
    expect(soloLoDicho('Pedro', ['a Laura'])).toBeNull();
    expect(soloLoDicho('Laura 52123456', ['Laura 52123456'])).toBe('Laura');
    expect(soloLoDicho(null, ['a'])).toBeNull();
  });
});

describe('entradas hostiles', () => {
  it('un mensaje larguísimo no bloquea el servidor', () => {
    const inicio = performance.now();
    for (const t of [`cédula ${'a'.repeat(300)}`, 'cc '.repeat(500)]) {
      expect(ocultarDatosDelMensaje(t)).toBe(t);
    }
    expect(performance.now() - inicio).toBeLessThan(500);
  });
});
