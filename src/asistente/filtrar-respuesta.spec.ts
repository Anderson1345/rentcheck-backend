import {
  cifrasPermitidas,
  extraerCifras,
  filtrarRespuesta,
  recortar,
  reemplazarUrls,
  TEXTO_CIFRAS_NO_VERIFICADAS,
} from './filtrar-respuesta';

describe('reemplazarUrls', () => {
  it('reemplaza http, https y www por "[enlace omitido]" sin comerse la puntuación', () => {
    expect(reemplazarUrls('Mira https://rentcheck.com/pagos?id=1.')).toBe(
      'Mira [enlace omitido].',
    );
    expect(reemplazarUrls('Entra a http://a.co/x, luego sigue')).toBe(
      'Entra a [enlace omitido], luego sigue',
    );
    expect(reemplazarUrls('Visita www.ejemplo.com/ruta (ahora)')).toBe(
      'Visita [enlace omitido] (ahora)',
    );
    expect(reemplazarUrls('(ver https://x.com/y)')).toBe(
      '(ver [enlace omitido])',
    );
  });

  it('reemplaza dominios sin esquema con extensiones comunes', () => {
    expect(
      reemplazarUrls('Escribe a ejemplo.com o a sitio.gov.co/tramite'),
    ).toBe('Escribe a [enlace omitido] o a [enlace omitido]');
  });

  it('no toca texto normal, números ni cifras de dinero', () => {
    const texto = 'Debes $1.500.000 en 3 períodos, vence el 5.';
    expect(reemplazarUrls(texto)).toBe(texto);
  });
});

describe('extraerCifras', () => {
  it('encuentra cifras con $ y las normaliza sin espacios', () => {
    expect(extraerCifras('Debe $1.234.567 y $ 800.000, no $50')).toEqual([
      '$1.234.567',
      '$800.000',
      '$50',
    ]);
  });

  it('no incluye el punto final de la oración ni cifras sin $', () => {
    expect(extraerCifras('Son $1.500.000. Y 3 contratos.')).toEqual([
      '$1.500.000',
    ]);
  });

  it('admite negativos y decimales', () => {
    expect(extraerCifras('Saldo -$2.000 o $1.500,50')).toEqual([
      '-$2.000',
      '$1.500,50',
    ]);
  });
});

describe('cifrasPermitidas', () => {
  it('toma solo los valores de los campos *_cop (a cualquier profundidad) de los resultados', () => {
    const permitidas = cifrasPermitidas(
      [
        {
          ok: true,
          datos: {
            saldo_cop: '$1.500.000',
            morosos: [{ saldo_cop: '$300.000', unidad: 'Apto $9.999' }],
            texto: 'Aquí dice $7.777.777 pero no es un *_cop',
          },
        },
      ],
      '',
    );
    expect(permitidas.has('$1.500.000')).toBe(true);
    expect(permitidas.has('$300.000')).toBe(true);
    expect(permitidas.has('$7.777.777')).toBe(false);
    expect(permitidas.has('$9.999')).toBe(false);
  });

  it('también permite las cifras que escribió el usuario en su mensaje', () => {
    const permitidas = cifrasPermitidas([], 'Tengo $2.000.000 ¿alcanza?');
    expect(permitidas.has('$2.000.000')).toBe(true);
  });

  it('ignora resultados sin datos y valores que no son texto', () => {
    const permitidas = cifrasPermitidas(
      [{ ok: false }, { ok: true, datos: { x_cop: 123, y_cop: null } }],
      '',
    );
    expect(permitidas.size).toBe(0);
  });
});

describe('recortar', () => {
  it('deja intacto lo corto y recorta lo largo a 1500 caracteres como máximo', () => {
    expect(recortar('hola')).toBe('hola');
    const largo = 'a'.repeat(2000);
    expect(recortar(largo).length).toBeLessThanOrEqual(1500);
    expect(recortar(largo).length).toBeGreaterThan(1400);
  });
});

describe('filtrarRespuesta', () => {
  const resultados = [{ ok: true, datos: { saldo_cop: '$1.500.000' } }];

  it('una cifra correcta pasa', () => {
    const r = filtrarRespuesta({
      texto: 'Te deben $1.500.000.',
      resultados,
      mensajeUsuario: '¿quién me debe?',
    });
    expect(r.cifrasInvalidas).toEqual([]);
    expect(r.texto).toBe('Te deben $1.500.000.');
  });

  it('una cifra inventada se reporta como inválida', () => {
    const r = filtrarRespuesta({
      texto: 'Te deben $9.999.999 y $1.500.000.',
      resultados,
      mensajeUsuario: 'hola',
    });
    expect(r.cifrasInvalidas).toEqual(['$9.999.999']);
  });

  it('una cifra que dijo el usuario en su mensaje pasa', () => {
    const r = filtrarRespuesta({
      texto: 'Con $2.000.000 sí te alcanza.',
      resultados: [],
      mensajeUsuario: 'Tengo $2.000.000',
    });
    expect(r.cifrasInvalidas).toEqual([]);
  });

  it('también cuenta como cifra no verificada si el modelo reescribe la cifra (sin puntos)', () => {
    const r = filtrarRespuesta({
      texto: 'Te deben $1500000.',
      resultados,
      mensajeUsuario: '',
    });
    expect(r.cifrasInvalidas).toEqual(['$1500000']);
  });

  it('elimina las URLs y recorta a 1500', () => {
    const r = filtrarRespuesta({
      texto: `Abre https://x.com/a. ${'b'.repeat(2000)}`,
      resultados: [],
      mensajeUsuario: '',
    });
    expect(r.texto).toContain('[enlace omitido]');
    expect(r.texto).not.toContain('https://');
    expect(r.texto.length).toBeLessThanOrEqual(1500);
  });

  it('el texto fijo seguro es el pedido', () => {
    expect(TEXTO_CIFRAS_NO_VERIFICADAS).toBe(
      'No pude confirmar las cifras con certeza. Abre la pantalla correspondiente para verlas.',
    );
  });
});
