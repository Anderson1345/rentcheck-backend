import { type LoQueHay, queToca } from './que-toca';

const AHORA = new Date();
const enHoras = (horas: number) =>
  new Date(AHORA.getTime() + horas * 3_600_000);
const visita = (
  estado: NonNullable<LoQueHay['visita']>['estado'],
  horas = 5,
): LoQueHay['visita'] => ({
  estado,
  horarios: [enHoras(horas)],
  escogido: estado === 'CONFIRMADA' ? enHoras(horas) : null,
});
const BASE: LoQueHay = {
  estado: 'ABIERTA',
  la_bloqueaste: false,
  ultimo_autor: 'INQUILINO',
  visita: null,
  contrato_por_aceptar: false,
};
const ESCRIBIO_QUIEN_ARRIENDA = { ultimo_autor: 'ARRENDADOR' } as const;

describe('queToca (BK3 H5)', () => {
  it.each<[string, Partial<LoQueHay>, arrendador: string, quienBusca: string]>([
    ['alguien preguntó', {}, 'RESPONDER', 'ESPERAR'],
    ['ya le respondieron', ESCRIBIO_QUIEN_ARRIENDA, 'ESPERAR', 'RESPONDER'],
    ['sin mensajes', { ultimo_autor: null }, 'ESPERAR', 'ESPERAR'],
    [
      'horarios por escoger',
      { ...ESCRIBIO_QUIEN_ARRIENDA, visita: visita('PROPUESTA') },
      'ESPERAR',
      'ESCOGER_HORARIO',
    ],
    [
      'todos los horarios ya pasaron',
      { visita: visita('PROPUESTA', -1) },
      'PROPONER_OTRO_HORARIO',
      'ESPERAR',
    ],
    [
      'ninguno le sirvió',
      { visita: visita('NINGUNO_SIRVE') },
      'PROPONER_OTRO_HORARIO',
      'ESPERAR',
    ],
    [
      'visita por hacer',
      { ...ESCRIBIO_QUIEN_ARRIENDA, visita: visita('CONFIRMADA') },
      'IR_A_LA_VISITA',
      'RESPONDER',
    ],
    [
      'la visita ya pasó',
      { visita: visita('CONFIRMADA', -1) },
      'RESPONDER',
      'ESPERAR',
    ],
    [
      'cerrada',
      { estado: 'CERRADA', visita: visita('PROPUESTA') },
      'NADA',
      'NADA',
    ],
    ['quien mira la bloqueó', { la_bloqueaste: true }, 'NADA', 'NADA'],
    [
      'hay un contrato por aceptar, antes que todo lo demás',
      { contrato_por_aceptar: true, visita: visita('PROPUESTA') },
      'RESPONDER',
      'ACEPTAR_CONTRATO',
    ],
    [
      'un contrato por aceptar en una cerrada',
      { contrato_por_aceptar: true, estado: 'CERRADA' },
      'NADA',
      'ACEPTAR_CONTRATO',
    ],
  ])('%s', (_caso, datos, arrendador, quienBusca) => {
    const hay = { ...BASE, ...datos };
    expect([
      queToca('ARRENDADOR', hay, AHORA),
      queToca('INQUILINO', hay, AHORA),
    ]).toEqual([arrendador, quienBusca]);
  });
});
