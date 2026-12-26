import { type TemaDeArreglo, temaDeArreglo } from './tema-arreglo';

describe('De qué fue un arreglo (BK3 H6)', () => {
  it.each<[string, TemaDeArreglo]>([
    ['Gotea la llave del lavamanos', 'AGUA'],
    ['El sanitario está tapado', 'AGUA'],
    ['No sale agua de la ducha', 'AGUA'],
    ['Se rompió un tubo en la cocina', 'AGUA'],
    ['Se fue la luz en las habitaciones', 'LUZ'],
    ['El tomacorriente de la sala hizo corto', 'LUZ'],
    ['Cambiar el bombillo del baño', 'LUZ'],
    ['Huele a gas en la cocina', 'GAS'],
    ['El calentador no prende', 'GAS'],
    ['Fuga de gas en la estufa', 'GAS'],
    ['Mancha de humedad en la pared recién pintada', 'HUMEDAD'],
    ['Hay una gotera en el techo', 'HUMEDAD'],
    ['Moho detrás del clóset', 'HUMEDAD'],
    ['La CHAPA de la entrada se trabó', 'PUERTAS'],
    ['La ventana no cierra y entra agua', 'PUERTAS'],
    ['La puerta de la nevera quedó floja', 'ELECTRODOMESTICOS'],
    ['La lavadora bota agua', 'ELECTRODOMESTICOS'],
    ['Pintar la alcoba', 'PINTURA'],
    ['Se pintó la sala', 'PINTURA'],
    ['Hay ratones', 'OTRO'],
    ['Gasté mucho tiempo esperando', 'OTRO'],
    ['Me toma una hora abrirlo', 'OTRO'],
    ['Doña Luz dice que hay ratones', 'OTRO'],
    ['Lo pidió Luz Marina, del 302', 'OTRO'],
    ['LUZ DAÑADA EN EL PASILLO', 'LUZ'],
    ['', 'OTRO'],
  ])('«%s» es %s', (texto, tema) => {
    expect(temaDeArreglo(texto)).toBe(tema);
  });

  it('mira también el título, y sin ninguno de los dos es OTRO', () => {
    expect(temaDeArreglo('Nevera', 'No enfría')).toBe('ELECTRODOMESTICOS');
    expect(temaDeArreglo(null, undefined)).toBe('OTRO');
  });

  it('un texto muy largo no lo demora', () => {
    const largo = 'se filtr doña llave corto toma de '.repeat(20_000);
    const inicio = performance.now();
    temaDeArreglo('x'.repeat(200_000), 'Luz '.repeat(50_000), largo);
    expect(performance.now() - inicio).toBeLessThan(1_000);
  });
});
