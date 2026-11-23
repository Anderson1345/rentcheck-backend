import { construirReferenciaPago, leerReferenciaPago } from './referencia-pago';

const PAGO_ID = '123e4567-e89b-12d3-a456-426614174000';

describe('referencia de pago', () => {
  it('construye y lee la referencia en minúsculas', () => {
    const referencia = construirReferenciaPago(PAGO_ID.toUpperCase(), 12);

    expect(referencia).toBe(`RC-${PAGO_ID}-12`);
    expect(leerReferenciaPago(referencia)).toEqual({
      pagoId: PAGO_ID,
      intento: 12,
    });
  });

  it.each(['1', '999'])('acepta el intento %s', (intento) => {
    expect(leerReferenciaPago(`RC-${PAGO_ID}-${intento}`)?.intento).toBe(
      Number(intento),
    );
  });

  it.each([
    ['', 1],
    ['no-es-uuid', 1],
    [PAGO_ID, 0],
    [PAGO_ID, 1000],
    [PAGO_ID, 1.5],
    [PAGO_ID, Number.NaN],
  ])('rechaza argumentos inválidos', (pagoId, intento) => {
    expect(() => construirReferenciaPago(pagoId, intento)).toThrow(Error);
  });

  it('incluye mensajes claros en español', () => {
    expect(() => construirReferenciaPago('x', 1)).toThrow(
      'El ID del pago debe ser un UUID válido.',
    );
    expect(() => construirReferenciaPago(PAGO_ID, 0)).toThrow(
      'El intento debe ser un entero entre 1 y 999.',
    );
  });

  it.each([
    '',
    `rc-${PAGO_ID}-1`,
    `RC-${PAGO_ID}-01`,
    `RC-${PAGO_ID}-0`,
    `RC-${PAGO_ID}-1000`,
    `RC-${PAGO_ID}-1 `,
    ` RC-${PAGO_ID}-1`,
    `RC-${PAGO_ID.toUpperCase()}-1`,
    'RC-not-a-uuid-1',
  ])('devuelve null para referencia inválida: %s', (referencia) => {
    expect(leerReferenciaPago(referencia)).toBeNull();
  });

  it('devuelve null sin lanzar si recibe un valor no string en runtime', () => {
    expect(leerReferenciaPago(null as unknown as string)).toBeNull();
  });
});
