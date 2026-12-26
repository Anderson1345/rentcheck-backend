import type { FiltrosPortal } from '../../anuncio/tipos';
import { armarZonas } from '../zonas';
import { entenderTexto, sinEntender } from './entender-texto';
import { lugaresConocidos } from './lugares-dichos';

const lugar = (ciudad: string, barrio: string, localidad?: string) => ({
  ciudad,
  localidad: localidad ?? null,
  barrio,
  anuncios: 1,
});
/** Como los daría `GET /portal/zonas`, con nombres que también son palabras de todos los días. */
const LUGARES = lugaresConocidos(
  armarZonas([
    lugar('Bogotá', 'Niza', 'Suba'),
    lugar('Bogotá', 'Chapinero Alto', 'Chapinero'),
    lugar('Bogotá', 'El Bosque', 'Usme'),
    lugar('Bogotá', 'Centro', 'La Candelaria'),
    lugar('Bogotá', '20 de Julio', 'San Cristóbal'),
    lugar('Bogotá', '7 de Agosto', 'Barrios Unidos'),
    lugar('Bogotá', 'La Paz'),
    lugar('Bogotá', 'Buenavista'),
    lugar('Bogotá', 'Florencia', 'Engativá'),
    lugar('Bogotá', 'Casa Blanca', 'Suba'),
    lugar('Florencia', 'Las Malvinas'),
    lugar('Bello', 'Niquía'),
    lugar('Medellín', 'El Poblado'),
    lugar('Tunja', 'Las Nieves'),
  ]),
);
const leer = (texto: string) => {
  const { filtros, palabras } = entenderTexto(texto, LUGARES);
  return {
    filtros,
    no: sinEntender(texto, palabras).map((pedazo) => pedazo.texto),
  };
};
const pesos = (cuanto: number) => ({ maximo_centavos: cuanto * 100 });
const APTO = { tipo: 'APARTAMENTO' } as const;

type Caso = [string, FiltrosPortal, string[]?];

const FRASES: Caso[] = [
  // Lo de todos los días.
  [
    'Busco un apartamento en Suba de 2 habitaciones, hasta 1.500.000, que acepten mascotas',
    {
      ...APTO,
      zonas: ['Suba'],
      habitaciones_minimas: 2,
      mascotas: true,
      ...pesos(1_500_000),
    },
  ],
  [
    'apto suba 2 hab 1500000',
    {
      ...APTO,
      zonas: ['Suba'],
      habitaciones_minimas: 2,
      ...pesos(1_500_000),
    },
  ],
  [
    'Casa en Tunja con parqueadero y tres alcobas por dos millones',
    {
      tipo: 'CASA',
      ciudad: 'Tunja',
      parqueadero: true,
      habitaciones_minimas: 3,
      ...pesos(2_000_000),
    },
  ],
  ['Un local en Chapinero', { tipo: 'LOCAL', zonas: ['Chapinero'] }],
  [
    'busco una habitación amoblada en Chapinero Alto',
    { tipo: 'HABITACION', amoblado: true, zonas: ['Chapinero Alto'] },
  ],
  ['arriendo de parqueadero en Niza', { tipo: 'PARQUEADERO', zonas: ['Niza'] }],
  [
    'Apartaestudio en Bogotá D.C., con ascensor y con historia',
    { ...APTO, ciudad: 'Bogotá', ascensor: true, con_historia: true },
  ],
  ['en Suba o Niza, con ascensor', { zonas: ['Suba', 'Niza'], ascensor: true }],
  // Plata, de todas las formas en que se dice.
  ['máximo $1.200.000 mensuales', pesos(1_200_000)],
  ["que no pase de 1'500.000", pesos(1_500_000)],
  ['hasta 1,500,000 pesos', pesos(1_500_000)],
  ['hasta 800 mil', pesos(800_000)],
  ['800mil', pesos(800_000)],
  ['ochocientos cincuenta mil pesos', pesos(850_000)],
  ['un millón doscientos', pesos(1_200_000)],
  ['millón y medio', pesos(1_500_000)],
  ['dos millones quinientos mil', pesos(2_500_000)],
  ['1.5 millones', pesos(1_500_000)],
  ['1,8M', pesos(1_800_000)],
  ['medio millón', pesos(500_000)],
  ['un palo y medio', pesos(1_500_000)],
  ['900 lucas', pesos(900_000)],
  ['entre 1 y 2 millones', pesos(2_000_000)],
  ['de 800 mil a 1 millón', pesos(1_000_000)],
  ['no más de dos millones trescientos', pesos(2_300_000)],
  ['mi presupuesto es de 2 millones', pesos(2_000_000)],
  ['2 millones, máximo 2.300.000', pesos(2_300_000), ['2 millones']],
  // Lo que es plata y no es un máximo.
  ['desde 1 millón', {}, ['desde 1 millón']],
  ['más de 2 millones', {}, ['más de 2 millones']],
  ['gano 3 millones y busco apartamento', { ...APTO }, ['gano 3 millones']],
  [
    'apartamento de 1.500.000 con administración de 200 mil',
    { ...APTO, ...pesos(1_500_000) },
    ['administración de 200 mil'],
  ],
  // Números que no son plata ni habitaciones.
  [
    'apartamento en piso 5, por la calle 80',
    { ...APTO },
    ['piso 5', 'calle 80'],
  ],
  [
    'apartamento de 60 m2, estrato 4, 2 baños',
    { ...APTO },
    ['60 m2', 'estrato 4', '2 baños'],
  ],
  [
    'cuarto piso con dos habitaciones',
    { habitaciones_minimas: 2 },
    ['cuarto piso'],
  ],
  ['para mudarme el 7 de agosto', {}, ['7 de agosto']],
  [
    'casa de 3 alcobas 2 baños 1.800.000',
    { tipo: 'CASA', habitaciones_minimas: 3, ...pesos(1_800_000) },
    ['2 baños'],
  ],
  ['mínimo 2 o 3 habitaciones', { habitaciones_minimas: 2 }],
  ['más de 2 habitaciones', { habitaciones_minimas: 3 }],
  ['máximo 2 habitaciones', {}, ['máximo 2 habitaciones']],
  ['apartamento de una habitación', { ...APTO, habitaciones_minimas: 1 }],
  [
    'una habitación en un apartamento, 600 mil',
    { tipo: 'HABITACION', ...pesos(600_000) },
  ],
  // Lo que se niega.
  ['apartamento sin mascotas', { ...APTO, mascotas: false }],
  ['somos dos personas sin mascotas', {}, ['dos personas']],
  ['no tengo mascotas ni codeudor', { sin_codeudor: true }],
  [
    'no tengo codeudor pero sí tengo un perro',
    { sin_codeudor: true, mascotas: true },
  ],
  ['tengo codeudor', {}],
  ['que no pidan fiador', { sin_codeudor: true }],
  ['que no necesite codeudor', { sin_codeudor: true }],
  ['que no sea amoblado', { amoblado: false }],
  ['sin amoblar', { amoblado: false }],
  ['con muebles', { amoblado: true }],
  ['tengo mis muebles', {}, ['muebles']],
  ['no necesito parqueadero', {}],
  ['no importa si tiene ascensor', {}],
  ['amoblado o no', {}],
  ['con o sin parqueadero', {}],
  ['sin parqueadero', { parqueadero: false }],
  ['sin codeudor y parqueadero', { sin_codeudor: true }, ['parqueadero']],
  ['sin codeudor y con parqueadero', { sin_codeudor: true, parqueadero: true }],
  ['casa o apartamento en Tunja', { ciudad: 'Tunja' }, ['casa o apartamento']],
  ['que no sea casa', {}, ['no sea casa']],
  // Lugares con nombre de otra cosa.
  ['que no suba de 1 millón', pesos(1_000_000)],
  ['un apartamento bello', { ...APTO }, ['bello']],
  ['apartamento en Bello', { ...APTO, ciudad: 'Bello' }],
  ['cerca al centro comercial', {}, ['cerca al centro comercial']],
  ['en el centro', { zonas: ['Centro'] }],
  ['para vivir en paz', {}, ['paz']],
  ['en el barrio La Paz', { zonas: ['La Paz'] }],
  ['apartamento con buena vista', { ...APTO }, ['vista']],
  ['en el 20 de Julio', { zonas: ['20 de Julio'] }],
  ['apartamento en Casa Blanca', { ...APTO, zonas: ['Casa Blanca'] }],
  ['en Florencia', { ciudad: 'Florencia' }],
  ['en Florencia, Bogotá', { ciudad: 'Bogotá', zonas: ['Florencia'] }],
  ['en Medellín o Tunja', {}, ['Medellín o Tunja']],
  ['menos en Suba', {}, ['menos en Suba']],
  [
    'vivo en Suba y busco en Chapinero',
    { zonas: ['Chapinero'] },
    ['vivo en Suba'],
  ],
  ['trabajo desde casa', {}, ['trabajo desde casa']],
  [
    'local comercial en Tunja, tengo dos gatos',
    { tipo: 'LOCAL', ciudad: 'Tunja', mascotas: true },
  ],
  ['sin ascensor no', {}, ['sin ascensor']],
  ['llámame al 3001234567', {}, ['llámame al 3001234567']],
  ['no importa si es amoblado, que reciban mascotas', { mascotas: true }],
  [
    '1.800.000 máximo, 2 millones 3 cuartos',
    { ...pesos(1_800_000), habitaciones_minimas: 3 },
    ['2 millones'],
  ],
  // Mal escritas.
  [
    'apartamneto de 2 avitasiones en usaken',
    { ...APTO, habitaciones_minimas: 2, zonas: ['Usaquén'] },
  ],
  [
    'aparta estudio en chapineo con parquiadero',
    { ...APTO, zonas: ['Chapinero'], parqueadero: true },
  ],
  [
    'amueblao, con masctas y 2 miyones',
    { amoblado: true, mascotas: true, ...pesos(2_000_000) },
  ],
  ['en fontivon, sin codeudr', { zonas: ['Fontibón'], sin_codeudor: true }],
  ['alcova en engatiba', { tipo: 'HABITACION', zonas: ['Engativá'] }],
  ['dosientos mil pesitos', pesos(200_000), ['pesitos']],
  ['en el departamento de Boyacá', {}, ['departamento de Boyacá']],
  // Lo que se cuenta de las personas no es un filtro (R18).
  [
    'somos una pareja venezolana con dos hijos, apartamento en Suba',
    { ...APTO, zonas: ['Suba'] },
    ['pareja venezolana con dos hijos'],
  ],
  ['familia cristiana', {}, ['familia cristiana']],
  // Nada que entender.
  ['hola, buenas tardes', {}],
  ['', {}],
];

describe('«Dilo con tus palabras», sin IA (BK3 H6)', () => {
  it('son 60 frases o más', () => {
    expect(FRASES.length).toBeGreaterThanOrEqual(60);
  });

  it.each(FRASES)('«%s»', (texto, filtros, no = []) => {
    expect(leer(texto)).toEqual({ filtros, no });
  });

  it('siempre responde lo mismo, y sin tildes ni mayúsculas también', () => {
    const texto = 'APARTAMENTO EN USAQUEN, MAXIMO UN MILLON OCHOCIENTOS';
    expect(leer(texto)).toEqual(leer(texto));
    expect(leer(texto).filtros).toEqual({
      ...APTO,
      zonas: ['Usaquén'],
      ...pesos(1_800_000),
    });
  });

  it('un texto larguísimo no lo demora', () => {
    for (const trozo of [
      '1.',
      '1.000',
      'dos ',
      'no ni y ',
      'en ',
      'a',
      'millon ',
      'de 1 a ',
      'suba o ',
      'apartamentoo ',
      '$ ',
    ]) {
      const texto = trozo.repeat(Math.ceil(3_000 / trozo.length));
      const inicio = performance.now();
      leer(texto);
      expect([trozo, performance.now() - inicio < 1_500]).toEqual([
        trozo,
        true,
      ]);
    }
  });

  it('con miles de barrios tampoco se demora', () => {
    const silabas = 'ma re lo ti gu san per cho vi dre qui no'.split(' ');
    const de = (n: number) => silabas[n % silabas.length];
    const nombre = (i: number) =>
      `Villa ${de(i)}${de(i * 7 + 3)}${de(Math.floor(i / 12))} ${de(i * 5)}${de(Math.floor(i / 144))}`;
    const barrios = Array.from({ length: 5_000 }, (_, i) =>
      lugar(i % 3 ? 'Bogotá' : 'Cali', nombre(i)),
    );
    const zonas = armarZonas(barrios);
    expect(zonas.barrios.length).toBeGreaterThan(1_500);
    const texto = 'busco en chapineroz o en usakenn o en villa rara '
      .repeat(6)
      .slice(0, 300);
    const inicio = performance.now();
    const { palabras } = entenderTexto(texto, lugaresConocidos(zonas));
    sinEntender(texto, palabras);
    expect(performance.now() - inicio).toBeLessThan(300);
  });
});
