import {
  decidirAccionPorEvento,
  EstadoPagoLocal,
  MotivoDecision,
} from './decision-evento';
import { DatosEventoWompi } from './decision-evento';

const PAGO_ID = '123e4567-e89b-12d3-a456-426614174000';
const OTRO_PAGO_ID = '123e4567-e89b-12d3-a456-426614174001';

function pago(estado: EstadoPagoLocal, id = PAGO_ID) {
  return { id, estado, montoCentavos: 25000 };
}

function evento(
  estado: DatosEventoWompi['estado'],
  referencia = `RC-${PAGO_ID}-1`,
  montoCentavos = 25000,
): DatosEventoWompi {
  return {
    evento: 'transaction.updated',
    transaccionId: 'wompi-transaction-1',
    referencia,
    montoCentavos,
    moneda: 'COP',
    estado,
  };
}

const ESTADOS_PAGO: EstadoPagoLocal[] = [
  'PENDIENTE',
  'APROBADO',
  'RECHAZADO',
  'REEMPLAZADO',
  'ANULADO',
];

const CASOS_TABLA: Array<
  [DatosEventoWompi['estado'], EstadoPagoLocal, string, MotivoDecision]
> = [];

for (const estadoEvento of [
  'APPROVED',
  'DECLINED',
  'VOIDED',
  'ERROR',
  'PENDING',
  'DESCONOCIDO',
] as const) {
  for (const estadoPago of ESTADOS_PAGO) {
    let accion: string;
    let motivo: MotivoDecision;

    if (estadoEvento === 'PENDING' || estadoEvento === 'DESCONOCIDO') {
      accion = 'IGNORAR';
      motivo = 'ESTADO_NO_FINAL';
    } else if (estadoEvento === 'APPROVED') {
      if (estadoPago === 'PENDIENTE') {
        accion = 'CONFIRMAR_PAGO';
        motivo = 'APROBADO_POR_PASARELA';
      } else if (estadoPago === 'APROBADO') {
        accion = 'IGNORAR';
        motivo = 'YA_APROBADO';
      } else {
        accion = 'REVISION_MANUAL';
        motivo = 'ESTADO_PAGO_NO_PERMITE';
      }
    } else if (estadoEvento === 'VOIDED') {
      if (estadoPago === 'PENDIENTE') {
        accion = 'RECHAZAR_INTENTO';
        motivo = 'ANULADO_POR_PASARELA';
      } else if (estadoPago === 'APROBADO') {
        accion = 'REVISION_MANUAL';
        motivo = 'ANULACION_DE_PAGO_APROBADO';
      } else {
        accion = 'IGNORAR';
        motivo = 'SIN_EFECTO';
      }
    } else if (estadoPago === 'PENDIENTE') {
      accion = 'RECHAZAR_INTENTO';
      motivo = 'RECHAZADO_POR_PASARELA';
    } else {
      accion = 'IGNORAR';
      motivo = 'SIN_EFECTO';
    }

    CASOS_TABLA.push([estadoEvento, estadoPago, accion, motivo]);
  }
}

describe('decidirAccionPorEvento', () => {
  it.each(CASOS_TABLA)(
    'decide %s cuando el pago está %s',
    (estadoEvento, estadoPago, accion, motivo) => {
      expect(
        decidirAccionPorEvento({
          pago: pago(estadoPago),
          datosEvento: evento(estadoEvento),
        }),
      ).toEqual({ accion, motivo });
    },
  );

  it('envía a revisión un pago inexistente antes de validar la referencia', () => {
    expect(
      decidirAccionPorEvento({ pago: null, datosEvento: evento('APPROVED') }),
    ).toEqual({ accion: 'REVISION_MANUAL', motivo: 'PAGO_NO_ENCONTRADO' });
  });

  it('envía a revisión una referencia mal formada', () => {
    expect(
      decidirAccionPorEvento({
        pago: pago('PENDIENTE'),
        datosEvento: evento('APPROVED', 'referencia-invalida'),
      }),
    ).toEqual({ accion: 'REVISION_MANUAL', motivo: 'REFERENCIA_INVALIDA' });
  });

  it('envía a revisión una referencia perteneciente a otro pago', () => {
    expect(
      decidirAccionPorEvento({
        pago: pago('PENDIENTE'),
        datosEvento: evento('APPROVED', `RC-${OTRO_PAGO_ID}-1`),
      }),
    ).toEqual({ accion: 'REVISION_MANUAL', motivo: 'REFERENCIA_NO_COINCIDE' });
  });

  it.each(ESTADOS_PAGO)(
    'envía a revisión un APPROVED con monto distinto cuando el pago está %s',
    (estadoPago) => {
      expect(
        decidirAccionPorEvento({
          pago: pago(estadoPago),
          datosEvento: evento('APPROVED', `RC-${PAGO_ID}-1`, 25001),
        }),
      ).toEqual({ accion: 'REVISION_MANUAL', motivo: 'MONTO_NO_COINCIDE' });
    },
  );

  it('no modifica las entradas', () => {
    const entrada = {
      pago: pago('PENDIENTE'),
      datosEvento: evento('APPROVED'),
    };
    const antes = structuredClone(entrada);

    decidirAccionPorEvento(entrada);

    expect(entrada).toEqual(antes);
  });

  it('nunca lanza si los datos contienen una propiedad de referencia que falla', () => {
    const datosConReferenciaHostil = Object.defineProperty(
      evento('APPROVED'),
      'referencia',
      {
        get() {
          throw new Error('No se pudo leer la referencia.');
        },
      },
    );

    expect(() =>
      decidirAccionPorEvento({
        pago: pago('PENDIENTE'),
        datosEvento: datosConReferenciaHostil,
      }),
    ).not.toThrow();
    expect(
      decidirAccionPorEvento({
        pago: pago('PENDIENTE'),
        datosEvento: datosConReferenciaHostil,
      }),
    ).toEqual({ accion: 'REVISION_MANUAL', motivo: 'REFERENCIA_INVALIDA' });
  });
});
