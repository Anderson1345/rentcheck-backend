import { createHash } from 'node:crypto';
import {
  calcularFirmaIntegridad,
  construirCadenaEvento,
  EventoWompi,
  verificarChecksumEvento,
} from './firma-wompi';

const SECRETO_EVENTOS = 'prod_events_OcHnIzeBl5socpwByQ4hA52Em3USQ93Z';
const CADENA_EVENTO =
  '1234-1610641025-49201APPROVED44900001530291411prod_events_OcHnIzeBl5socpwByQ4hA52Em3USQ93Z';

function checksumDe(cadena: string): string {
  return createHash('sha256').update(cadena, 'utf8').digest('hex');
}

function eventoPrueba(): EventoWompi {
  return {
    data: {
      transaction: {
        id: '1234-1610641025-49201',
        status: 'APPROVED',
        amount_in_cents: 4490000,
      },
    },
    signature: {
      properties: [
        'transaction.id',
        'transaction.status',
        'transaction.amount_in_cents',
      ],
      checksum: checksumDe(CADENA_EVENTO),
    },
    timestamp: 1530291411,
  };
}

describe('firmas de Wompi', () => {
  it('construye la cadena del evento en el orden declarado', () => {
    expect(construirCadenaEvento(eventoPrueba(), SECRETO_EVENTOS)).toBe(
      CADENA_EVENTO,
    );
  });

  it('verifica el checksum calculado independientemente desde la cadena literal', () => {
    const evento = eventoPrueba();
    const esperado = checksumDe(CADENA_EVENTO);

    expect(evento.signature.checksum).toBe(esperado);
    expect(
      verificarChecksumEvento({ evento, secretoEventos: SECRETO_EVENTOS }),
    ).toBe(true);
    expect(
      verificarChecksumEvento({
        evento,
        checksumEncabezado: esperado.toUpperCase(),
        secretoEventos: SECRETO_EVENTOS,
      }),
    ).toBe(true);
  });

  it.each([
    [
      'monto',
      (evento: EventoWompi) => {
        const transaccion = evento.data.transaction as Record<string, unknown>;
        transaccion.amount_in_cents = 4490001;
      },
    ],
    [
      'estado',
      (evento: EventoWompi) => {
        const transaccion = evento.data.transaction as Record<string, unknown>;
        transaccion.status = 'DECLINED';
      },
    ],
    [
      'marca de tiempo',
      (evento: EventoWompi) => {
        evento.timestamp += 1;
      },
    ],
  ])('rechaza cambios en %s', (_nombre, cambiar) => {
    const evento = eventoPrueba();
    cambiar(evento);

    expect(
      verificarChecksumEvento({ evento, secretoEventos: SECRETO_EVENTOS }),
    ).toBe(false);
  });

  it('rechaza secreto incorrecto y checksum de encabezado distinto', () => {
    const evento = eventoPrueba();
    expect(
      verificarChecksumEvento({ evento, secretoEventos: 'otro-secreto' }),
    ).toBe(false);
    expect(
      verificarChecksumEvento({
        evento,
        checksumEncabezado: '0'.repeat(64),
        secretoEventos: SECRETO_EVENTOS,
      }),
    ).toBe(false);
  });

  it.each([
    ['sin signature', { data: {}, timestamp: 1 }],
    [
      'properties vacías',
      {
        data: { transaction: { id: 'x' } },
        signature: { properties: [], checksum: '00' },
        timestamp: 1,
      },
    ],
    [
      'properties mal tipadas',
      {
        data: { transaction: { id: 'x' } },
        signature: { properties: ['transaction.id', 2], checksum: '00' },
        timestamp: 1,
      },
    ],
    [
      'ruta inexistente',
      {
        data: { transaction: { id: 'x' } },
        signature: { properties: ['transaction.status'], checksum: '00' },
        timestamp: 1,
      },
    ],
    [
      'timestamp no entero',
      {
        data: { transaction: { id: 'x' } },
        signature: { properties: ['transaction.id'], checksum: '00' },
        timestamp: 1.5,
      },
    ],
  ])('devuelve false y no lanza para evento %s', (_nombre, evento) => {
    expect(() =>
      verificarChecksumEvento({
        evento,
        secretoEventos: SECRETO_EVENTOS,
      }),
    ).not.toThrow();
    expect(
      verificarChecksumEvento({ evento, secretoEventos: SECRETO_EVENTOS }),
    ).toBe(false);
  });

  it('rechaza valores de ruta que no sean primitivos string/number/boolean', () => {
    const evento = eventoPrueba();
    const transaccion = evento.data.transaction as Record<string, unknown>;
    transaccion.amount_in_cents = null;

    expect(() => construirCadenaEvento(evento, SECRETO_EVENTOS)).toThrow(
      'Una propiedad firmada no tiene un valor primitivo válido.',
    );
    expect(
      verificarChecksumEvento({ evento, secretoEventos: SECRETO_EVENTOS }),
    ).toBe(false);
  });

  it('calcula integridad SHA-256 sobre la concatenación literal', () => {
    const cadena = 'REF-ABCDE-123452500000COPsecreto-de-prueba';
    const esperado = checksumDe(cadena);

    expect(
      calcularFirmaIntegridad({
        referencia: 'REF-ABCDE-12345',
        montoCentavos: 2500000,
        moneda: 'COP',
        secretoIntegridad: 'secreto-de-prueba',
      }),
    ).toBe(esperado);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'rechaza monto inválido %s',
    (montoCentavos) => {
      expect(() =>
        calcularFirmaIntegridad({
          referencia: 'REF-ABCDE-12345',
          montoCentavos,
          moneda: 'COP',
          secretoIntegridad: 'secreto-de-prueba',
        }),
      ).toThrow();
    },
  );

  it('valida moneda, referencia y secreto sin filtrar el secreto en el error', () => {
    const secreto = 'secreto-confidencial';
    expect(() =>
      calcularFirmaIntegridad({
        referencia: 'REF-ABCDE-12345',
        montoCentavos: 2500000,
        moneda: 'USD',
        secretoIntegridad: secreto,
      }),
    ).toThrow('La moneda debe ser COP.');
    expect(() =>
      calcularFirmaIntegridad({
        referencia: '  ',
        montoCentavos: 2500000,
        moneda: 'COP',
        secretoIntegridad: secreto,
      }),
    ).toThrow('La referencia no puede estar vacía.');

    let mensajeError = '';
    try {
      calcularFirmaIntegridad({
        referencia: 'REF-ABCDE-12345',
        montoCentavos: 2500000,
        moneda: 'COP',
        secretoIntegridad: '',
      });
    } catch (error) {
      mensajeError = error instanceof Error ? error.message : String(error);
    }
    expect(mensajeError).toBe('El secreto de integridad no puede estar vacío.');
    expect(mensajeError).not.toContain(secreto);
  });
});
