/** De qué fue un arreglo. Es lo ÚNICO que se dice de él: el texto lo escribió alguien que vivía ahí (R16). */
export const TEMAS_DE_ARREGLO = [
  'AGUA',
  'LUZ',
  'GAS',
  'HUMEDAD',
  'PUERTAS',
  'PINTURA',
  'ELECTRODOMESTICOS',
  'OTRO',
] as const;
export type TemaDeArreglo = (typeof TEMAS_DE_ARREGLO)[number];

/** Una persona que se llama Luz no es un daño de la luz: con trato («doña luz»), o como nombre y apellido («Luz Marina»). */
const SE_LLAMA_LUZ = [
  /(?<!\p{L})(?:do[ñn]a|se[ñn]ora|se[ñn]orita|sra|srta|vecina|inquilina)\.? luz(?!\p{L})/giu,
  /(?<!\p{L})Luz(?= \p{Lu}\p{Ll})/gu,
];

/**
 * Las palabras de cada tema, por su comienzo («gote» es gotera y gotea). El orden decide cuando un texto trae varias: la
 * puerta de la nevera es de la nevera, y una mancha de humedad en la pared no es de pintura.
 */
const PALABRAS: [Exclude<TemaDeArreglo, 'OTRO'>, RegExp][] = [
  [
    'GAS',
    /(?<![a-z])(?:gas(?![a-z])|gasodomestic|calentador|pilotos?(?![a-z]))/,
  ],
  [
    'ELECTRODOMESTICOS',
    /(?<![a-z])(?:electrodomestic|never|refrigerador|congelador|lavador|secador|estufa|horno|microondas|televisor|tv(?![a-z])|aire acondicionado|ventilador|extractor|licuador)/,
  ],
  [
    'HUMEDAD',
    /(?<![a-z])(?:humed|moho|hongos?(?![a-z])|goteras?(?![a-z])|filtra|se filtr)/,
  ],
  [
    'PUERTAS',
    /(?<![a-z])(?:puertas?(?![a-z])|porton|chapas?(?![a-z])|cerradura|cerrojo|bisagra|ventanas?(?![a-z])|ventanal|vidrio)/,
  ],
  [
    'AGUA',
    /(?<![a-z])(?:aguas?(?![a-z])|got(?:ea|ean|eo|eando|ear)(?![a-z])|llaves?(?![a-z])|grifo|tuber|tubos?(?![a-z])|cisterna|sanitario|inodoro|lavamanos|lavaplatos|lavadero|ducha|regadera|desag|sifon|canerias?(?![a-z])|tanque|destap|tapado|fuga|bomba de agua)/,
  ],
  [
    'LUZ',
    /(?<![a-z])(?:luz(?![a-z])|luces(?![a-z])|electric|bombill|tomacorriente|toma de corriente|enchufe|interruptor|corto ?circuito|(?:un|hizo|hace) corto(?![a-z])|breaker|tacos?(?![a-z])|energia|lampara|cableado)/,
  ],
  ['PINTURA', /(?<![a-z])(?:pintu|pinto(?![a-z])|pintar|pintad|repint|estuco)/],
];

const sinTildes = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** El tema de un arreglo, por lo que se escribió. Lo que no se reconoce es OTRO. Pura. */
export function temaDeArreglo(
  ...textos: (string | null | undefined)[]
): TemaDeArreglo {
  const texto = textos.filter(Boolean).join('. ').normalize('NFC');
  const limpio = sinTildes(
    SE_LLAMA_LUZ.reduce((queda, nombre) => queda.replace(nombre, ' '), texto),
  );
  return PALABRAS.find(([, palabras]) => palabras.test(limpio))?.[0] ?? 'OTRO';
}
