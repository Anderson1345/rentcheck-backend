import {
  type EspacioDeFoto,
  ESPACIOS_DE_FOTO,
  espacioDeFoto,
} from './espacio-de-foto';

describe('espacioDeFoto', () => {
  it.each<[EspacioDeFoto, string[]]>([
    ['SALA', ['Sala', ' la sala ', 'SALA-COMEDOR', 'Sala 1', 'Salas']],
    ['COMEDOR', ['Comedor', 'comedor auxiliar', 'El comedor.']],
    ['COCINA', ['Cocina integral', 'cocina', 'Foto de la cocina', 'Cocineta']],
    [
      'HABITACION',
      [
        'Habitación principal',
        'habitacion',
        'HABITACIÓN 2',
        'Habitaciones',
        'Segunda habitación',
        'Otra alcoba',
        'Alcoba con baño',
        'Cuarto',
        'Cuarto 3',
        'Cuarto principal',
        'cuartos',
        'Cuarto de servicio',
        'Dormitorio',
      ],
    ],
    [
      'BANO',
      [
        'Baño',
        'Baño 2',
        'Baño2',
        'baños',
        'bano social',
        'Cuarto de baño',
        'Baño de la habitación principal',
      ],
    ],
    ['TERRAZA', ['Terraza', 'terraza comunal']],
    ['FACHADA', ['Fachada', 'La fachada del edificio']],
    ['OTRO', ['Otro', 'OTRA', 'otros']],
  ])('%s', (espacio, textos) => {
    for (const texto of textos) {
      expect([texto, espacioDeFoto(texto)]).toEqual([texto, espacio]);
    }
  });

  it('reconoce cada uno de la lista escrito tal cual', () => {
    for (const espacio of ESPACIOS_DE_FOTO) {
      expect(espacioDeFoto(espacio)).toBe(espacio);
    }
  });

  it('lo que no es de la lista, o no se sabe, es null', () => {
    for (const texto of [
      '',
      '   ',
      '123',
      'Foto 1',
      '🛋️',
      'Balcón',
      'Patio',
      'Garaje',
      'Zona de ropas',
      'Cuarto de ropas',
      'Cuarto útil',
      'Cuarto piso',
      'Cuarto de Eufrasia 3001234567',
      'Vista desde la terraza',
      'Entrada de la cocina',
      'Salida',
      'Salamanca',
      'Otra cosa',
      'Calle 127 # 70-20',
    ]) {
      expect([texto, espacioDeFoto(texto)]).toEqual([texto, null]);
    }
  });
});
