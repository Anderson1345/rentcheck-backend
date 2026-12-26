import {
  codificarCursor,
  decodificarCursor,
  type OrdenBusqueda,
} from './orden';

const id = '0b36fcd5-2f0a-411d-96d5-7e17bffcef45';
const crudo = (texto: string) =>
  Buffer.from(texto, 'utf8').toString('base64url');

describe('El cursor de la búsqueda (BK3 H4)', () => {
  it.each<[OrdenBusqueda, string]>([
    ['NUEVOS', '2026-12-26T19:52:00.123Z'],
    ['PRECIO', '6442450941'],
    ['TAMANO', '54.25'],
    ['TAMANO', '0'],
  ])('%s: va y vuelve', (orden, llave) => {
    const cursor = codificarCursor(orden, { llave, id });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodificarCursor(orden, cursor)).toEqual({ llave, id });
  });

  it.each<[string, OrdenBusqueda, string]>([
    ['vacío', 'NUEVOS', ''],
    ['cualquier cosa', 'NUEVOS', 'hola'],
    ['de otro orden', 'PRECIO', crudo(`TAMANO|54|${id}`)],
    ['sin id', 'PRECIO', crudo('PRECIO|54')],
    ['con un id que no es', 'PRECIO', crudo('PRECIO|54|1; DROP TABLE')],
    ['con algo de más', 'PRECIO', crudo(`PRECIO|54|${id}|x`)],
    [
      'con un precio que no cabe',
      'PRECIO',
      crudo(`PRECIO|${'9'.repeat(30)}|${id}`),
    ],
    ['con un tamaño que no es', 'TAMANO', crudo(`TAMANO|NaN|${id}`)],
    [
      'un día que no existe',
      'NUEVOS',
      crudo(`NUEVOS|2026-02-31T00:00:00.000Z|${id}`),
    ],
    [
      'una hora que no existe',
      'NUEVOS',
      crudo(`NUEVOS|2026-02-01T25:00:00.000Z|${id}`),
    ],
  ])('%s: 400', (_, orden, cursor) => {
    expect(() => decodificarCursor(orden, cursor)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          codigo: 'CURSOR_INVALIDO',
        }) as unknown,
      }) as Error,
    );
  });
});
