import { buscarUnidades } from './buscar-unidad';

const u = (
  id: string,
  nombre: string,
  direccion = 'Calle 45 # 12-30',
  tipo = 'APARTAMENTO',
) => ({ id, nombre, tipo, direccion });
const ids = (pedido: string, unidades: ReturnType<typeof u>[]) =>
  buscarUnidades(pedido, unidades).map((x) => x.id);

describe('buscarUnidades', () => {
  const todas = [
    u('a', 'Apto 302'),
    u('b', 'Apto 402'),
    u('c', 'Local 5', 'Carrera 15 # 88-40', 'LOCAL'),
    u('d', 'Habitación Azul', 'Avenida Bogotá 3'),
  ];
  it.each([
    ['302', ['a']],
    ['el 302', ['a']],
    ['apartamento 302', ['a']],
    ['APTO302', ['a']],
    ['habitacion azul', ['d']],
    ['el local', ['c']],
    ['el local de la carrera 15', ['c']],
    ['Cra 15', ['c']],
    ['avenida bogota', ['d']],
    ['apto', ['a', 'b', 'd']],
    ['calle 45', ['a', 'b']],
    ['30', ['a', 'b']],
    ['3', ['d']],
    ['999', []],
    ['el', []],
    ['', []],
  ])('«%s»', (pedido, esperado) => {
    expect(ids(pedido, todas)).toEqual(esperado);
  });

  it('el nombre manda sobre la dirección, y el nombre exacto sobre el parecido', () => {
    expect(
      ids('302', [u('a', 'Apto 302'), u('b', 'Casa', 'Calle 302 # 1-2')]),
    ).toEqual(['a']);
    expect(ids('302', [u('a', 'Apto 302A'), u('b', 'Apto 302')])).toEqual([
      'b',
    ]);
    expect(
      ids('302', [
        u('a', 'Apto 302', 'Calle 1'),
        u('b', 'Apto 302', 'Calle 2'),
      ]),
    ).toEqual(['a', 'b']);
  });

  it('un id no es un nombre: no encuentra nada', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(ids(id, [u(id, 'Apto 302')])).toEqual([]);
  });
});
