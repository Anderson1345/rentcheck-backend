import { LecturaComprobante, MEDIOS_COMPROBANTE } from './tipos';

describe('tipos de lectura de comprobante', () => {
  it('define los medios cerrados y permite campos nulos', () => {
    const lectura: LecturaComprobante = {
      monto_centavos: null,
      fecha: null,
      medio: null,
      numero_aprobacion: null,
      referencia: null,
    };

    expect(lectura).toEqual({
      monto_centavos: null,
      fecha: null,
      medio: null,
      numero_aprobacion: null,
      referencia: null,
    });
    expect(MEDIOS_COMPROBANTE).toEqual([
      'NEQUI',
      'DAVIPLATA',
      'BREB',
      'PSE',
      'BANCOLOMBIA',
      'TRANSFERENCIA_OTRO',
      'CONSIGNACION',
      'DESCONOCIDO',
    ]);
  });
});
