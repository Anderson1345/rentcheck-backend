import { extraerTransaccionDeEvento } from './evento-wompi';

function cuerpoValido(): Record<string, unknown> {
  return {
    event: 'transaction.updated',
    data: {
      transaction: {
        id: 'tx-123',
        reference: 'RC-abc-1',
        amount_in_cents: 12500,
        currency: 'COP',
        status: 'APPROVED',
        customer_email: 'persona@example.com',
        phone_number: '3001234567',
      },
    },
    sent_at: '2026-11-23T00:00:00Z',
  };
}

describe('extraerTransaccionDeEvento', () => {
  it('extrae solo los campos permitidos e ignora los campos extra', () => {
    const resultado = extraerTransaccionDeEvento(cuerpoValido());

    expect(resultado).toEqual({
      ok: true,
      datos: {
        evento: 'transaction.updated',
        transaccionId: 'tx-123',
        referencia: 'RC-abc-1',
        montoCentavos: 12500,
        moneda: 'COP',
        estado: 'APPROVED',
      },
    });
    expect(JSON.stringify(resultado)).not.toContain('persona@example.com');
    expect(JSON.stringify(resultado)).not.toContain('3001234567');
    expect(JSON.stringify(resultado)).not.toContain('sent_at');
  });

  it('acepta un estado desconocido sin filtrar datos adicionales', () => {
    const cuerpo = cuerpoValido();
    const data = cuerpo.data as Record<string, unknown>;
    const transaction = data.transaction as Record<string, unknown>;
    transaction.status = 'approved';

    expect(extraerTransaccionDeEvento(cuerpo)).toMatchObject({
      ok: true,
      datos: { estado: 'DESCONOCIDO' },
    });
  });

  it.each([null, undefined, [], 'texto', 42, true])(
    'rechaza cuerpo no objeto: %s',
    (cuerpo) => {
      expect(extraerTransaccionDeEvento(cuerpo)).toEqual({
        ok: false,
        motivo: 'CUERPO_INVALIDO',
      });
    },
  );

  it.each([undefined, null, 'Transaction.updated', 'transaction.created'])(
    'rechaza evento no soportado: %s',
    (event) => {
      expect(extraerTransaccionDeEvento({ ...cuerpoValido(), event })).toEqual({
        ok: false,
        motivo: 'EVENTO_NO_SOPORTADO',
      });
    },
  );

  it.each([
    ['sin data', { event: 'transaction.updated' }],
    ['data nulo', { event: 'transaction.updated', data: null }],
    ['transaction ausente', { event: 'transaction.updated', data: {} }],
    [
      'transaction array',
      { event: 'transaction.updated', data: { transaction: [] } },
    ],
  ])('rechaza transacción inválida (%s)', (_caso, cuerpo) => {
    expect(extraerTransaccionDeEvento(cuerpo)).toEqual({
      ok: false,
      motivo: 'TRANSACCION_INVALIDA',
    });
  });

  it.each([
    ['id vacío', 'id', ''],
    ['id con espacio borde', 'id', ' tx'],
    ['referencia vacía', 'reference', ''],
    ['referencia con espacio borde', 'reference', 'ref '],
    ['monto texto', 'amount_in_cents', '100'],
    ['monto decimal', 'amount_in_cents', 1.2],
    ['monto cero', 'amount_in_cents', 0],
    ['monto negativo', 'amount_in_cents', -1],
    ['monto no seguro', 'amount_in_cents', Number.MAX_SAFE_INTEGER + 1],
    ['moneda distinta', 'currency', 'USD'],
  ])('rechaza %s', (_caso, campo, valor) => {
    const cuerpo = cuerpoValido();
    const data = cuerpo.data as Record<string, unknown>;
    const transaction = data.transaction as Record<string, unknown>;
    transaction[campo] = valor;

    expect(extraerTransaccionDeEvento(cuerpo)).toEqual({
      ok: false,
      motivo: 'TRANSACCION_INVALIDA',
    });
  });

  it('no lanza ante propiedades que lanzan al leerse', () => {
    const cuerpo = Object.defineProperty({}, 'event', {
      get() {
        throw new Error('fallo');
      },
    });

    expect(() => extraerTransaccionDeEvento(cuerpo)).not.toThrow();
    expect(extraerTransaccionDeEvento(cuerpo)).toEqual({
      ok: false,
      motivo: 'CUERPO_INVALIDO',
    });
  });
});
