import { Prisma } from '@prisma/client';
import {
  armarAnuncioPublico,
  type FilaAnuncioPublico,
  rutasDelAnuncio,
  tituloArmado,
} from './anuncio-publico';

const AHORA = new Date();
const CARPETA = 'inmuebles/i1/unidades/u1/ficha/';
const foto = (id: string, datos: object = {}) => ({
  id,
  espacio: 'Sala',
  ruta: `${CARPETA}${id}.jpg`,
  miniatura_ruta: null as string | null,
  visible: true,
  tomada_en: AHORA,
  sin_ubicacion_en: AHORA,
  mostrar_habitada_en: null,
  ...datos,
});

const fila = (unidad: object = {}, datos: object = {}): FilaAnuncioPublico => ({
  codigo: 'K7M2QX9A',
  titulo: null,
  descripcion: null,
  estado: 'PUBLICADO',
  confirmado_en: AHORA,
  oculto_en: null,
  creado_en: AHORA,
  arrendador: { nombre: 'Rosalba Quintanilla' },
  unidad: {
    id: 'u1',
    inmueble_id: 'i1',
    tipo: 'APARTAMENTO',
    uso_permitido: 'RESIDENCIAL',
    canon_base_centavos: 120_000_000,
    metros_cuadrados: new Prisma.Decimal('54.5'),
    numero_habitaciones: 2,
    numero_banos: 1,
    ocupantes_maximos: 3,
    acepta_mascotas: true,
    piso: 3,
    amoblado: false,
    parqueadero: 'NO_TIENE',
    administracion: 'INCLUIDA',
    administracion_centavos: null,
    servicios_incluidos: true,
    servicios_estimado_centavos: null,
    respaldo_pedido: 'CODEUDOR',
    disponible_desde: null,
    ascensor: null,
    inmueble: { ciudad: 'Bogotá', localidad: 'Suba', barrio: 'Niza' },
    contratos: [],
    fotos_ficha: [foto('a')],
    ...unidad,
  },
  ...datos,
});

const armar = (f: FilaAnuncioPublico, opciones = {}) =>
  armarAnuncioPublico(f, (ruta) => `firmada:${ruta}`, {
    ahora: AHORA,
    ...opciones,
  });

describe('tituloArmado', () => {
  it.each([
    ['APARTAMENTO', 2, 'Apartamento de 2 habitaciones'],
    ['APARTAMENTO', 1, 'Apartamento de 1 habitación'],
    ['APARTAMENTO', 0, 'Apartamento'],
    ['CASA', 4, 'Casa de 4 habitaciones'],
    ['HABITACION', 1, 'Habitación'],
    ['LOCAL', null, 'Local'],
    ['PARQUEADERO', 3, 'Parqueadero'],
  ] as const)('%s con %p: %s', (tipo, habitaciones, titulo) => {
    expect(tituloArmado(tipo, habitaciones)).toBe(titulo);
  });
});

describe('armarAnuncioPublico', () => {
  it('sin_deposito solo va en vivienda; en lo demás ni se menciona', () => {
    expect(armar(fila()).sin_deposito).toBe(true);
    for (const lugar of [
      { tipo: 'LOCAL', uso_permitido: 'COMERCIAL' },
      { tipo: 'PARQUEADERO' },
    ]) {
      expect(armar(fila(lugar))).not.toHaveProperty('sin_deposito');
    }
  });

  it('lo que no aplica al lugar no sale, aunque haya quedado guardado', () => {
    expect(armar(fila({ tipo: 'PARQUEADERO' }))).toMatchObject({
      titulo: 'Parqueadero',
      numero_habitaciones: null,
      acepta_mascotas: null,
      servicios_incluidos: null,
    });
    expect(armar(fila({ tipo: 'CASA' })).piso).toBe(3);
  });

  it('un barrio, una localidad o una ciudad con un celular o una dirección no se muestran', () => {
    const lugar = (barrio: string, localidad: string, ciudad: string) => {
      const cuerpo = armar(fila({ inmueble: { barrio, localidad, ciudad } }));
      return [cuerpo.barrio, cuerpo.localidad, cuerpo.ciudad];
    };
    expect(lugar(' Niza ', 'Suba', 'Bogotá')).toEqual([
      'Niza',
      'Suba',
      'Bogotá',
    ]);
    expect(
      lugar('Niza 300 123 4567', 'Calle 127 # 70-20', 'rosa@correo.com'),
    ).toEqual([null, null, 'Colombia']);
    expect(lugar('  ', '', '')).toEqual([null, null, 'Colombia']);
  });

  it('de quien arrienda, solo el primer nombre, y solo si es un nombre', () => {
    const quien = (nombre: string) =>
      armar(fila({}, { arrendador: { nombre } })).arrienda;
    expect(quien('Rosalba Quintanilla')).toBe('Rosalba');
    for (const raro of ['3001234567', 'rosa@correo.com', 'rosa.com', '']) {
      expect(quien(raro)).toBe('Quien arrienda');
    }
  });

  it('las fotos van en orden, con la miniatura si la hay, y ninguna de otra carpeta', () => {
    const f = fila({
      fotos_ficha: [
        foto('a', { miniatura_ruta: `${CARPETA}mini.jpg` }),
        foto('escondida', { visible: false }),
        foto('b', { espacio: 'Cuarto de Eufrasia 3001234567' }),
        foto('ajena', { ruta: 'fotos-inventario/c1/x.jpg' }),
      ],
    });
    expect(armar(f).fotos).toEqual([
      {
        url: `firmada:${CARPETA}a.jpg`,
        miniatura_url: `firmada:${CARPETA}mini.jpg`,
        espacio: 'SALA',
      },
      {
        url: `firmada:${CARPETA}b.jpg`,
        miniatura_url: `firmada:${CARPETA}b.jpg`,
        espacio: null,
      },
    ]);
    expect(rutasDelAnuncio(f)).toEqual([
      `${CARPETA}a.jpg`,
      `${CARPETA}mini.jpg`,
      `${CARPETA}b.jpg`,
    ]);
    expect(armar(f, { maximoDeFotos: 1 }).fotos).toHaveLength(1);
    expect(rutasDelAnuncio(f, { maximoDeFotos: 1 })).toHaveLength(2);
  });
});
