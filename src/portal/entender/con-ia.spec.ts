import 'reflect-metadata';
import type { FiltrosPortal } from '../../anuncio/tipos';
import { armarZonas } from '../zonas';
import { completarConIa, type EncontradoIa } from './con-ia';
import { entenderTexto, sinEntender } from './entender-texto';
import { lugaresConocidos } from './lugares-dichos';

const LUGARES = lugaresConocidos(
  armarZonas([
    { ciudad: 'Tunja', localidad: null, barrio: 'Las Nieves', anuncios: 1 },
  ]),
);
const encontrado = (
  filtro: EncontradoIa['filtro'],
  valor: string,
  frase: string,
): EncontradoIa => ({ filtro, valor, frase });

function completar(texto: string, ...encontrados: EncontradoIa[]) {
  const entendido = entenderTexto(texto, LUGARES);
  const filtros = completarConIa(
    entendido,
    sinEntender(texto, entendido.palabras),
    encontrados,
    LUGARES,
  );
  return {
    filtros,
    no: sinEntender(texto, entendido.palabras).map((pedazo) => pedazo.texto),
  };
}

describe('Lo que agrega la IA (BK3 H6)', () => {
  it.each<[string, EncontradoIa, FiltrosPortal]>([
    [
      'vivo con mi labrador',
      encontrado('mascotas', 'SI', 'labrador'),
      { mascotas: true },
    ],
    [
      'arriendo hasta 1.500',
      encontrado('maximo_pesos', '1500000', '1.500'),
      { maximo_centavos: 150_000_000 },
    ],
    [
      'no más de dos',
      encontrado('maximo_pesos', '2000000', 'no más de dos'),
      { maximo_centavos: 200_000_000 },
    ],
    [
      'en chapinerrro',
      encontrado('zona', 'chapinero', 'chapinerrro'),
      { zonas: ['Chapinero'] },
    ],
    [
      'un sitio para un negocio',
      encontrado('tipo', 'LOCAL', 'negocio'),
      { tipo: 'LOCAL' },
    ],
    [
      'para dormir 3 separados',
      encontrado('habitaciones_minimas', '3', '3 separados'),
      { habitaciones_minimas: 3 },
    ],
  ])('«%s»: %j sí entra', (texto, uno, filtros) => {
    expect(completar(texto).filtros).toEqual({});
    expect(completar(texto, uno).filtros).toEqual(filtros);
  });

  it('lo que entendió queda fuera de «no entendido»', () => {
    const uno = encontrado('mascotas', 'SI', 'labrador');
    expect(completar('mi labrador, y con jacuzzi', uno)).toEqual({
      filtros: { mascotas: true },
      no: ['jacuzzi'],
    });
  });

  it.each<[string, string, EncontradoIa]>([
    [
      'un valor que nadie escribió',
      'algo económico',
      encontrado('maximo_pesos', '1000000', 'económico'),
    ],
    [
      'un valor distinto del escrito',
      'hasta 1.500',
      encontrado('maximo_pesos', '1800000', '1.500'),
    ],
    [
      'lo que gana la persona',
      'gano 3 millones',
      encontrado('maximo_pesos', '3000000', '3 millones'),
    ],
    [
      'un mínimo dicho como máximo',
      'desde 1.500',
      encontrado('maximo_pesos', '1500000', '1.500'),
    ],
    [
      'un número que no es plata',
      'piso 5',
      encontrado('maximo_pesos', '5000000', '5'),
    ],
    [
      'una frase que no está en el texto',
      'algo bonito',
      encontrado('mascotas', 'SI', 'tengo un perro'),
    ],
    [
      'un tipo que no existe',
      'una finca',
      encontrado('tipo', 'FINCA', 'finca'),
    ],
    [
      'un lugar que no está en la lista',
      'en villavo',
      encontrado('ciudad', 'Villavicencio', 'villavo'),
    ],
    [
      'un lugar que está en la lista y nadie escribió',
      'en un barrio bonito',
      encontrado('zona', 'Chapinero', 'bonito'),
    ],
    [
      'donde no quiere vivir',
      'menos en Suba',
      encontrado('zona', 'Suba', 'Suba'),
    ],
    ['donde vive hoy', 'vivo en Suba', encontrado('zona', 'Suba', 'Suba')],
    [
      'habitaciones que nadie contó',
      'algo amplio',
      encontrado('habitaciones_minimas', '3', 'amplio'),
    ],
    [
      'algo distinto de sí o no',
      'mi labrador',
      encontrado('mascotas', 'TAL VEZ', 'labrador'),
    ],
    [
      'escoger entre dos que se pidieron',
      'casa o apartamento',
      encontrado('tipo', 'CASA', 'casa'),
    ],
  ])('no entra %s', (_, texto, uno) => {
    expect(completar(texto, uno).filtros).toEqual({});
  });

  it('nunca cambia lo que ya se entendió, ni lo que da igual', () => {
    const texto = 'apartamento, no necesito parqueadero, y un garage grandote';
    expect(
      completar(
        texto,
        encontrado('tipo', 'CASA', 'grandote'),
        encontrado('parqueadero', 'SI', 'grandote'),
      ).filtros,
    ).toMatchObject({ tipo: 'APARTAMENTO' });
    expect(
      completar(
        'no necesito parqueadero, algo grandote',
        encontrado('parqueadero', 'SI', 'grandote'),
      ).filtros,
    ).toEqual({});
  });
});
