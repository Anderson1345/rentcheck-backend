import { type FichaDelTotal, bajoElTotal, totalAlMes } from './total-al-mes';

const FICHA: FichaDelTotal = {
  tipo: 'APARTAMENTO',
  canon_base_centavos: 120_000_000,
  administracion: 'APARTE',
  administracion_centavos: 18_000_000,
  servicios_incluidos: false,
  servicios_estimado_centavos: 15_000_000,
};

describe('totalAlMes', () => {
  it('suma arriendo, administración aparte y servicios que no van incluidos, cada uno con su origen', () => {
    expect(totalAlMes(FICHA)).toEqual({
      total_centavos: 153_000_000,
      renglones: [
        {
          concepto: 'ARRIENDO',
          valor_centavos: 120_000_000,
          incluido: false,
          origen: 'DECLARADO',
        },
        {
          concepto: 'ADMINISTRACION',
          valor_centavos: 18_000_000,
          incluido: false,
          origen: 'DECLARADO',
        },
        {
          concepto: 'SERVICIOS',
          valor_centavos: 15_000_000,
          incluido: false,
          origen: 'ESTIMADO',
        },
      ],
    });
  });

  it('lo incluido y lo que no hay salen en cero, aunque la ficha guarde un valor viejo', () => {
    const { total_centavos, renglones } = totalAlMes({
      ...FICHA,
      administracion: 'INCLUIDA',
      servicios_incluidos: true,
    });
    expect(total_centavos).toBe(120_000_000);
    expect(
      renglones.map((r) => [r.concepto, r.valor_centavos, r.incluido]),
    ).toEqual([
      ['ARRIENDO', 120_000_000, false],
      ['ADMINISTRACION', 0, true],
      ['SERVICIOS', 0, true],
    ]);
    expect(
      totalAlMes({ ...FICHA, administracion: 'NO_HAY' }).renglones[1],
    ).toMatchObject({ valor_centavos: 0, incluido: false });
  });

  it('lo que nadie ha respondido no sale como cero: no sale', () => {
    const conceptos = (ficha: Partial<FichaDelTotal>) =>
      totalAlMes({ ...FICHA, ...ficha }).renglones.map((r) => r.concepto);
    expect(conceptos({ administracion: null })).toEqual([
      'ARRIENDO',
      'SERVICIOS',
    ]);
    expect(conceptos({ administracion_centavos: null })).toEqual([
      'ARRIENDO',
      'SERVICIOS',
    ]);
    expect(conceptos({ servicios_incluidos: null })).toEqual([
      'ARRIENDO',
      'ADMINISTRACION',
    ]);
  });

  it('a un parqueadero no se le suman servicios que quedaron de antes', () => {
    const { total_centavos, renglones } = totalAlMes({
      ...FICHA,
      tipo: 'PARQUEADERO',
    });
    expect(total_centavos).toBe(138_000_000);
    expect(renglones).toHaveLength(2);
  });

  it('la suma puede pasar de 32 bits', () => {
    const maximo = 2_147_483_647;
    expect(
      totalAlMes({
        ...FICHA,
        canon_base_centavos: maximo,
        administracion_centavos: maximo,
        servicios_estimado_centavos: maximo,
      }).total_centavos,
    ).toBe(6_442_450_941);
  });
});

describe('bajoElTotal', () => {
  it('solo cuando el total baja', () => {
    const mas = { ...FICHA, canon_base_centavos: 130_000_000 };
    expect(bajoElTotal(mas, FICHA)).toBe(true);
    expect(bajoElTotal(FICHA, mas)).toBe(false);
    expect(bajoElTotal(FICHA, FICHA)).toBe(false);
    expect(
      bajoElTotal(FICHA, { ...FICHA, servicios_estimado_centavos: 1 }),
    ).toBe(true);
    // Baja uno y sube el otro: el total es el mismo.
    expect(
      bajoElTotal(FICHA, {
        ...FICHA,
        canon_base_centavos: 119_000_000,
        administracion_centavos: 19_000_000,
      }),
    ).toBe(false);
  });

  it('borrar un valor no es bajarlo, y volver a ponerlo tampoco', () => {
    const sin = { ...FICHA, administracion_centavos: null };
    expect(bajoElTotal(FICHA, sin)).toBe(false);
    expect(bajoElTotal(sin, FICHA)).toBe(false);
    expect(bajoElTotal(FICHA, { ...FICHA, canon_base_centavos: 0 })).toBe(
      false,
    );
  });
});
