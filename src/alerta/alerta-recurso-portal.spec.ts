import { derivarRecurso } from './alerta-recurso.util';

const NADA = {
  pago_id: null,
  solicitud_mantenimiento_id: null,
  contrato_id: null,
  periodo: null,
};

describe('derivarRecurso — portal (BK3)', () => {
  it('una alerta de una conversación abre la conversación, aunque también diga el anuncio', () => {
    expect(
      derivarRecurso({ ...NADA, conversacion_id: 'c1', anuncio_id: 'a1' }),
    ).toEqual({ tipo: 'CONVERSACION', id: 'c1', contrato_id: null });
  });

  it('una alerta de un anuncio abre el anuncio', () => {
    expect(
      derivarRecurso({ ...NADA, conversacion_id: null, anuncio_id: 'a1' }),
    ).toEqual({ tipo: 'ANUNCIO', id: 'a1', contrato_id: null });
  });

  it('sin nada del portal, todo sigue como antes', () => {
    expect(
      derivarRecurso({
        ...NADA,
        contrato_id: 'k1',
        conversacion_id: null,
        anuncio_id: null,
      }),
    ).toEqual({ tipo: 'CONTRATO', id: 'k1', contrato_id: 'k1' });
  });
});
