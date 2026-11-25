import { compararLectura } from './comparar-lectura';
import { DatosComparacionComprobante, LecturaComprobante } from './tipos';

const lecturaBase: LecturaComprobante = {
  monto_centavos: 125_000,
  fecha: '2025-06-02',
  medio: 'PSE',
  numero_aprobacion: 'A1234',
  referencia: 'Pago RC-45',
};
const datosBase: DatosComparacionComprobante = {
  monto_centavos: 125_000,
  fecha: '2025-06-02',
  referencia: 'RC-45',
};

describe('compararLectura', () => {
  it('marca verde cuando coinciden monto, día y referencia esperada', () => {
    expect(compararLectura(lecturaBase, datosBase, datosBase)).toEqual({
      monto: 'IGUAL',
      fecha: 'IGUAL',
      referencia: 'IGUAL',
      semaforo: 'VERDE',
    });
  });

  it('marca rojo si el monto o la referencia difieren', () => {
    expect(
      compararLectura(
        { ...lecturaBase, monto_centavos: 124_999 },
        datosBase,
        datosBase,
      ).semaforo,
    ).toBe('ROJO');
    expect(
      compararLectura(
        { ...lecturaBase, referencia: 'otra' },
        datosBase,
        datosBase,
      ).semaforo,
    ).toBe('ROJO');
    expect(
      compararLectura(lecturaBase, datosBase, {
        ...datosBase,
        monto_centavos: 125_001,
      }).semaforo,
    ).toBe('ROJO');
  });

  it('marca amarillo si falta un dato o la fecha difiere', () => {
    const sinDatos = { monto_centavos: null, fecha: null, referencia: null };
    expect(compararLectura(lecturaBase, sinDatos, sinDatos).semaforo).toBe(
      'AMARILLO',
    );
    expect(
      compararLectura(lecturaBase, datosBase, {
        ...datosBase,
        fecha: '2025-06-03',
      }).semaforo,
    ).toBe('AMARILLO');
  });

  it('compara referencias ignorando mayúsculas y espacios', () => {
    const resultado = compararLectura(
      { ...lecturaBase, referencia: 'p a g o  rc-45' },
      datosBase,
      { ...datosBase, referencia: 'RC-45' },
    );
    expect(resultado.referencia).toBe('IGUAL');
  });

  it('considera el día de Bogotá para marcas de tiempo próximas a medianoche UTC', () => {
    const marcaUtc = new Date('2025-06-03T02:30:00.000Z');
    const resultado = compararLectura(
      lecturaBase,
      { ...datosBase, fecha: marcaUtc },
      { ...datosBase, fecha: '2025-06-02' },
    );
    expect(resultado.fecha).toBe('IGUAL');
    expect(resultado.semaforo).toBe('VERDE');
  });

  it('permite semáforo verde cuando no se esperaba referencia', () => {
    const resultado = compararLectura(lecturaBase, datosBase, {
      ...datosBase,
      referencia: null,
    });
    expect(resultado.referencia).toBe('SIN_DATO');
    expect(resultado.semaforo).toBe('VERDE');
  });
});
