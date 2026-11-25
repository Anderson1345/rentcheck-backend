import { validarLectura } from './validar-lectura';

function hoyEnBogota(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const obtener = (tipo: string) =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${obtener('year')}-${obtener('month')}-${obtener('day')}`;
}

function mananaEnBogota(): string {
  const [anio, mes, dia] = hoyEnBogota().split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia + 1)).toISOString().slice(0, 10);
}

const lecturaValida = {
  monto_centavos: 125_000,
  fecha: '2020-02-29',
  medio: 'NEQUI',
  numero_aprobacion: 'AbC123',
  referencia: 'Ref 123',
};

describe('validarLectura', () => {
  it('acepta campos válidos, descarta extras y devuelve advertencias vacías', () => {
    const resultado = validarLectura({
      ...lecturaValida,
      monto_centavos: '$1.250.000',
      campo_extra: 'se descarta',
    });

    expect(resultado).toEqual({
      ok: true,
      lectura: {
        monto_centavos: 125_000_000,
        fecha: '2020-02-29',
        medio: 'NEQUI',
        numero_aprobacion: 'AbC123',
        referencia: 'Ref 123',
      },
      advertencias: [],
    });
  });

  it('permite campos nulos y normaliza medios desconocidos', () => {
    expect(
      validarLectura({
        monto_centavos: null,
        fecha: null,
        medio: 'OTRO_MEDIO',
        numero_aprobacion: null,
        referencia: null,
      }),
    ).toEqual({
      ok: true,
      lectura: {
        monto_centavos: null,
        fecha: null,
        medio: 'DESCONOCIDO',
        numero_aprobacion: null,
        referencia: null,
      },
      advertencias: [],
    });
    expect(validarLectura({ medio: 'CONSIGNACION' })).toMatchObject({
      ok: true,
      lectura: { medio: 'CONSIGNACION' },
    });
  });

  it.each([
    ['monto_centavos', 'sin monto', 'MONTO_INVALIDO'],
    ['monto_centavos', 0, 'MONTO_FUERA_DE_RANGO'],
    ['monto_centavos', 10_000_000_001, 'MONTO_FUERA_DE_RANGO'],
    ['fecha', '2025-02-29', 'FECHA_INVALIDA'],
    ['fecha', mananaEnBogota(), 'FECHA_FUTURA'],
    ['numero_aprobacion', 'ABC_123', 'APROBACION_INVALIDA'],
    ['referencia', 'x'.repeat(61), 'REFERENCIA_INVALIDA'],
  ] as Array<[keyof typeof lecturaValida, unknown, string]>)(
    '%s inválido queda nulo, avisa y conserva los demás campos',
    (campo, valorInvalido, advertencia) => {
      const resultado = validarLectura({
        ...lecturaValida,
        [campo]: valorInvalido,
      });
      expect(resultado.ok).toBe(true);
      if (!resultado.ok) return;
      expect(resultado.lectura[campo]).toBeNull();
      expect(resultado.advertencias).toEqual([advertencia]);
      for (const [otroCampo, valor] of Object.entries(lecturaValida)) {
        if (otroCampo !== campo) {
          expect(
            resultado.lectura[otroCampo as keyof typeof lecturaValida],
          ).toBe(valor);
        }
      }
    },
  );

  it('conserva los campos válidos cuando varios campos son inválidos', () => {
    const resultado = validarLectura({
      ...lecturaValida,
      monto_centavos: 'no es monto',
      fecha: mananaEnBogota(),
      numero_aprobacion: 'ABC_123',
      referencia: 'r'.repeat(61),
      medio: 'CONSIGNACION',
    });

    expect(resultado).toEqual({
      ok: true,
      lectura: {
        monto_centavos: null,
        fecha: null,
        medio: 'CONSIGNACION',
        numero_aprobacion: null,
        referencia: null,
      },
      advertencias: [
        'MONTO_INVALIDO',
        'FECHA_FUTURA',
        'APROBACION_INVALIDA',
        'REFERENCIA_INVALIDA',
      ],
    });
  });

  it('elimina espacios y guiones del número de aprobación antes de validar', () => {
    expect(validarLectura({ numero_aprobacion: 'M123-45' })).toMatchObject({
      ok: true,
      lectura: { numero_aprobacion: 'M12345' },
      advertencias: [],
    });
  });

  it('rechaza entradas que no son objetos', () => {
    expect(validarLectura(null)).toEqual({
      ok: false,
      errores: ['La lectura debe ser un objeto.'],
    });
    expect(validarLectura([]).ok).toBe(false);
  });
});
