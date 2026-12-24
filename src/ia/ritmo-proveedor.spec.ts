import { leerLimite, RitmoProveedor } from './ritmo-proveedor';

const cabeceras = (quedan: string, reinicio: string) =>
  new Headers({
    'x-ratelimit-limit-tokens': '6000',
    'x-ratelimit-remaining-tokens': quedan,
    'x-ratelimit-reset-tokens': reinicio,
  });

describe('ritmo del proveedor (BK1 F8)', () => {
  it.each([
    ['7.66s', 7_660],
    ['2m59.56s', 179_560],
    ['120ms', 120],
    ['1h2m3s', 3_723_000],
  ])('lee la espera %s', (texto, ms) => {
    expect(leerLimite(cabeceras('100', texto))?.tokens?.reinicioMs).toBe(ms);
  });

  it('sin cabeceras, o ilegibles, no hay límite conocido', () => {
    expect(leerLimite(new Headers())).toBeUndefined();
    expect(leerLimite(cabeceras('muchos', '7s'))).toBeUndefined();
    expect(leerLimite(cabeceras('100', 'pronto'))).toBeUndefined();
    expect(new RitmoProveedor().esperaPara('m', 9_999, 0)).toBe(0);
  });

  it('dice cuánto falta para que quepa la petición, y se recupera con el tiempo', () => {
    const ritmo = new RitmoProveedor();
    // Quedan 1.000 de 6.000 y se llenan en 50 s: 100 por segundo.
    ritmo.anotar('m', leerLimite(cabeceras('1000', '50s')), 0);
    expect(ritmo.esperaPara('m', 900, 0)).toBe(0);
    expect(ritmo.esperaPara('m', 2_000, 0)).toBe(10_000);
    expect(ritmo.esperaPara('m', 2_000, 4_000)).toBe(6_000);
    expect(ritmo.esperaPara('m', 2_000, 10_000)).toBe(0);
    expect(ritmo.esperaPara('otro', 2_000, 0)).toBe(0);
  });

  it('una petición más grande que todo el límite no se frena: el servidor no sabe cuándo cabría', () => {
    const ritmo = new RitmoProveedor();
    ritmo.anotar('m', leerLimite(cabeceras('0', '60s')), 0);
    expect(ritmo.esperaPara('m', 7_000, 0)).toBe(0);
  });

  it('sin peticiones en el día, o en pausa por un 429, también espera', () => {
    const ritmo = new RitmoProveedor();
    ritmo.anotar(
      'm',
      leerLimite(
        new Headers({
          'x-ratelimit-limit-requests': '1000',
          'x-ratelimit-remaining-requests': '0',
          'x-ratelimit-reset-requests': '1000s',
        }),
      ),
      0,
    );
    expect(ritmo.esperaPara('m', 10, 0)).toBe(1_000);
    ritmo.pausar('m', 20_000, 0);
    expect(ritmo.esperaPara('m', 10, 5_000)).toBe(15_000);
    expect(ritmo.esperaPara('m', 10, 20_000)).toBe(0);
  });
});
