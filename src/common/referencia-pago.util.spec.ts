import { referenciaPago } from './referencia-pago.util';

const SECRETO = 'secreto-de-prueba-que-no-es-real';
const CONTRATO_A = '3f2b8c1e-5a4d-4e7f-9b6a-1c2d3e4f5a6b';
const CONTRATO_B = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ENERO = new Date(Date.UTC(2027, 0, 1));

describe('referenciaPago', () => {
  it('tiene el formato REF-XXXXX-XXXXX (10 caracteres)', () => {
    expect(referenciaPago(SECRETO, CONTRATO_A, ENERO)).toMatch(
      /^REF-[0-9A-Z]{5}-[0-9A-Z]{5}$/,
    );
  });

  it('usa solo el alfabeto Crockford: sin I, L, O ni U', () => {
    const periodos = Array.from(
      { length: 200 },
      (_, i) => new Date(Date.UTC(2020, i, 1)),
    );
    for (const periodo of periodos) {
      const referencia = referenciaPago(SECRETO, CONTRATO_A, periodo);
      expect(referencia).toMatch(
        /^REF-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{5}-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{5}$/,
      );
    }
  });

  it('es determinista: el mismo contrato y período dan siempre la misma referencia', () => {
    expect(referenciaPago(SECRETO, CONTRATO_A, ENERO)).toBe(
      referenciaPago(SECRETO, CONTRATO_A, ENERO),
    );
  });

  it('cualquier día del mismo mes da la misma referencia (el período es el mes)', () => {
    expect(referenciaPago(SECRETO, CONTRATO_A, ENERO)).toBe(
      referenciaPago(SECRETO, CONTRATO_A, new Date(Date.UTC(2027, 0, 17))),
    );
  });

  it('cambia con el período', () => {
    const referencias = new Set(
      Array.from({ length: 24 }, (_, mes) =>
        referenciaPago(SECRETO, CONTRATO_A, new Date(Date.UTC(2027, mes, 1))),
      ),
    );
    expect(referencias.size).toBe(24);
  });

  it('cambia con el contrato', () => {
    expect(referenciaPago(SECRETO, CONTRATO_A, ENERO)).not.toBe(
      referenciaPago(SECRETO, CONTRATO_B, ENERO),
    );
  });

  it('cambia con el secreto (no se puede calcular sin él)', () => {
    expect(referenciaPago(SECRETO, CONTRATO_A, ENERO)).not.toBe(
      referenciaPago('otro-secreto', CONTRATO_A, ENERO),
    );
  });

  it('no contiene el id del contrato en claro', () => {
    const referencia = referenciaPago(SECRETO, CONTRATO_A, ENERO);
    const sinGuiones = CONTRATO_A.replace(/-/g, '').toUpperCase();
    expect(referencia).not.toContain(CONTRATO_A);
    expect(referencia).not.toContain(sinGuiones.slice(0, 5));
    expect(referencia).not.toContain(sinGuiones.slice(-5));
  });

  it('no se parece al código de acceso RC-XXXX-XXXX', () => {
    expect(referenciaPago(SECRETO, CONTRATO_A, ENERO)).not.toMatch(
      /^RC-[A-Z0-9]{4}-[A-Z0-9]{4}$/,
    );
  });

  it('mide 15 caracteres en total: "REF-" + 5 + "-" + 5', () => {
    expect(referenciaPago(SECRETO, CONTRATO_A, ENERO)).toHaveLength(15);
  });
});
