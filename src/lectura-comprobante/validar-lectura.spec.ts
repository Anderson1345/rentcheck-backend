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

describe('validarLectura', () => {
  it('acepta campos válidos, normaliza monto textual y descarta extras', () => {
    const resultado = validarLectura({
      monto_centavos: '$1.250.000',
      fecha: '2020-02-29',
      medio: 'NEQUI',
      numero_aprobacion: 'AbC123',
      referencia: 'Ref 123',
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
    });
  });

  it('permite todos los campos nulos y convierte un medio fuera del conjunto a DESCONOCIDO', () => {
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
    });
  });

  it('rechaza monto cero, monto por encima del máximo, fechas imposibles y fechas futuras', () => {
    const resultado = validarLectura({
      monto_centavos: 0,
      fecha: mananaEnBogota(),
      numero_aprobacion: 'A123',
    });
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.errores).toHaveLength(2);

    expect(validarLectura({ monto_centavos: 10_000_000_001 }).ok).toBe(false);
    expect(validarLectura({ fecha: '2025-02-29' }).ok).toBe(false);
  });

  it('acepta el monto máximo permitido y rechaza campos conocidos mal formados', () => {
    expect(validarLectura({ monto_centavos: 10_000_000_000 }).ok).toBe(true);
    const resultado = validarLectura({
      monto_centavos: 'sin monto',
      fecha: '24/11/2025',
      numero_aprobacion: 'A-12',
      referencia: 'x'.repeat(61),
    });
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.errores).toHaveLength(4);
  });

  it('acepta números de aprobación de 4 y 40 caracteres y rechaza fuera del rango', () => {
    expect(validarLectura({ numero_aprobacion: 'A123' }).ok).toBe(true);
    expect(validarLectura({ numero_aprobacion: 'A'.repeat(40) }).ok).toBe(true);
    expect(validarLectura({ numero_aprobacion: 'A12' }).ok).toBe(false);
    expect(validarLectura({ numero_aprobacion: 'A'.repeat(41) }).ok).toBe(
      false,
    );
  });

  it('rechaza entradas que no son objetos', () => {
    expect(validarLectura(null).ok).toBe(false);
    expect(validarLectura([]).ok).toBe(false);
  });
});
