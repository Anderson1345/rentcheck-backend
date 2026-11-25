import { armarRespuestaLectura } from './armar-respuesta-lectura';

const ESPERADO = {
  periodo: '2026-11-01',
  monto_centavos: 150000000,
  referencia: 'REF-AB12C-DE34F',
  fecha: null,
} as const;

const REPORTADO = { monto_centavos: 150000000, fecha: '2026-11-05' };

const LECTURA_BUENA = {
  monto_centavos: '$1.500.000',
  fecha: '2026-11-05',
  medio: 'BREB',
  numero_aprobacion: 'A1234567',
  referencia: 'Arriendo REF-AB12C-DE34F',
};

function armar(
  crudo: unknown,
  reportado: {
    monto_centavos: number | null;
    fecha: string | null;
  } | null = REPORTADO,
) {
  return armarRespuestaLectura({
    crudo,
    reportado,
    esperado: ESPERADO,
    desdeCache: false,
  });
}

describe('armarRespuestaLectura', () => {
  it('todo coincide: VERDE, sin motivos, el monto del texto pasa a centavos y legible', () => {
    const r = armar(LECTURA_BUENA);
    expect(r.semaforo).toBe('VERDE');
    expect(r.motivos).toEqual([]);
    expect(r.comparacion).toEqual({
      monto: 'IGUAL',
      fecha: 'IGUAL',
      referencia: 'IGUAL',
    });
    expect(r.lectura).toEqual({
      monto_centavos: 150000000,
      fecha: '2026-11-05',
      medio: 'BREB',
      numero_aprobacion: 'A1234567',
      referencia: 'Arriendo REF-AB12C-DE34F',
      legible: true,
    });
    expect(r.esperado).toEqual(ESPERADO);
    expect(r.reportado).toEqual(REPORTADO);
  });

  it('la fecha reportada se compara como día de Bogotá, sin correrse un día', () => {
    // Si se pasara como Date (medianoche UTC), en Bogotá sería el día anterior y daría DIFIERE.
    const r = armar(LECTURA_BUENA, {
      monto_centavos: null,
      fecha: '2026-11-05',
    });
    expect(r.comparacion?.fecha).toBe('IGUAL');
  });

  it('monto distinto del esperado: ROJO con su motivo', () => {
    const r = armar({ ...LECTURA_BUENA, monto_centavos: '$1.450.000' });
    expect(r.semaforo).toBe('ROJO');
    expect(r.comparacion?.monto).toBe('DIFIERE');
    expect(r.motivos).toContain('MONTO_NO_COINCIDE');
  });

  it('referencia distinta de la esperada: ROJO', () => {
    const r = armar({ ...LECTURA_BUENA, referencia: 'REF-ZZZZZ-ZZZZZ' });
    expect(r.semaforo).toBe('ROJO');
    expect(r.motivos).toContain('REFERENCIA_NO_COINCIDE');
  });

  it('sin fecha reportada ni referencia leída: AMARILLO con sus motivos', () => {
    const r = armar({ ...LECTURA_BUENA, referencia: null }, null);
    expect(r.semaforo).toBe('AMARILLO');
    expect(r.reportado).toBeNull();
    expect(r.motivos).toEqual(['FECHA_SIN_DATO', 'REFERENCIA_SIN_DATO']);
  });

  it('fecha distinta de la reportada: AMARILLO', () => {
    const r = armar({ ...LECTURA_BUENA, fecha: '2026-11-04' });
    expect(r.semaforo).toBe('AMARILLO');
    expect(r.motivos).toEqual(['FECHA_NO_COINCIDE']);
  });

  it('legible es true con solo el monto o solo la fecha, y false sin ninguno de los dos', () => {
    expect(armar({ monto_centavos: '$1.500.000' }).lectura.legible).toBe(true);
    expect(armar({ fecha: '2026-11-05' }).lectura.legible).toBe(true);
    const soloAprobacion = armar({ numero_aprobacion: 'A1234567' });
    expect(soloAprobacion.lectura.legible).toBe(false);
    expect(soloAprobacion.semaforo).toBe('AMARILLO');
  });

  it('lectura inválida: SIN_LECTURA, campos en null y los errores como motivos', () => {
    const r = armar({ monto_centavos: 'abc', fecha: '2026-13-45' });
    expect(r.semaforo).toBe('SIN_LECTURA');
    expect(r.lectura).toEqual({
      monto_centavos: null,
      fecha: null,
      medio: null,
      numero_aprobacion: null,
      referencia: null,
      legible: false,
    });
    expect(r.comparacion).toBeNull();
    expect(r.motivos.length).toBeGreaterThan(0);
  });

  it('todo null (o solo el medio): SIN_LECTURA, sin comparación', () => {
    for (const crudo of [
      {
        monto_centavos: null,
        fecha: null,
        medio: null,
        numero_aprobacion: null,
        referencia: null,
      },
      { medio: 'DESCONOCIDO' },
      {},
    ]) {
      const r = armar(crudo);
      expect(r.semaforo).toBe('SIN_LECTURA');
      expect(r.comparacion).toBeNull();
      expect(r.lectura.legible).toBe(false);
      expect(r.motivos).toHaveLength(1);
    }
  });

  it('una respuesta que no es un objeto es SIN_LECTURA (nunca lanza)', () => {
    for (const crudo of [null, 'texto', 7, []]) {
      expect(armar(crudo).semaforo).toBe('SIN_LECTURA');
    }
  });

  it('conserva desde_cache', () => {
    const r = armarRespuestaLectura({
      crudo: LECTURA_BUENA,
      reportado: REPORTADO,
      esperado: ESPERADO,
      desdeCache: true,
    });
    expect(r.desde_cache).toBe(true);
  });
});
