import {
  cifrasPermitidas,
  extraerCifras,
  extraerMontos,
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

describe('extraerMontos: qué se considera una cifra de dinero y cuánto vale (pesos enteros)', () => {
  const valores = (texto: string) => extraerMontos(texto).map((m) => m.pesos);

  it('con "$": puntos de miles, espacios, negativos y centavos (los centavos se ignoran)', () => {
    expect(valores('Debe $1.234.567 y $ 800.000, no $50')).toEqual([
      1_234_567, 800_000, 50,
    ]);
    expect(valores('Saldo -$2.000 o $1.500,50')).toEqual([2_000, 1_500]);
    expect(valores('Son $1500000')).toEqual([1_500_000]);
  });

  it('(a) números con puntos de miles sin "$": "1.500.000", "800.000 pesos", "COP 1.500.000"', () => {
    expect(valores('Debes 1.500.000')).toEqual([1_500_000]);
    expect(valores('Faltan 800.000 pesos')).toEqual([800_000]);
    expect(valores('Total COP 1.500.000')).toEqual([1_500_000]);
    expect(valores('Son 1.250.300,75 pesos')).toEqual([1_250_300]);
  });

  it('(b) 4 o más dígitos seguidos de "pesos" o "COP", o precedidos por "COP"', () => {
    expect(valores('Son 1500000 pesos')).toEqual([1_500_000]);
    expect(valores('Son 2500 COP')).toEqual([2_500]);
    expect(valores('Total COP 900000')).toEqual([900_000]);
  });

  it('(c) "N millón/millones" y "N mil" con N numérico', () => {
    expect(valores('Son 1,5 millones')).toEqual([1_500_000]);
    expect(valores('Es 1 millón')).toEqual([1_000_000]);
    expect(valores('Son 2 millones')).toEqual([2_000_000]);
    expect(valores('Son 800 mil')).toEqual([800_000]);
    expect(valores('Unos 2,5 mil pesos')).toEqual([2_500]);
    expect(valores('Son 1.500 millones')).toEqual([1_500_000_000]);
  });

  it('no son cifras: años, fechas, porcentajes, números cortos sin "$" y artículos o numerales', () => {
    for (const texto of [
      'Fue en 2026',
      'El 15 de marzo de 2026',
      'Vence el 05/10/2026',
      'Sube el 30%',
      'El 100 % del IPC',
      'Dura 3 meses',
      'Tienes 5 días hábiles',
      'Según el artículo 18',
      'Ley 820 de 2003, artículo 22, numeral 7',
      'Son 120 contratos',
      'Quedan 999 pesos',
    ]) {
      expect(extraerMontos(texto)).toEqual([]);
    }
  });

  it('cada monto se cuenta una sola vez (no se duplica "$1.500.000" como puntos de miles)', () => {
    expect(extraerMontos('Te deben $1.500.000.')).toHaveLength(1);
    expect(extraerMontos('Te deben $1.500.000 pesos.')).toHaveLength(1);
  });

  it('extraerCifras devuelve el texto de cada cifra como se escribió', () => {
    expect(extraerCifras('Debe $1.234.567 y 800 mil, no $50')).toEqual([
      '$1.234.567',
      '800 mil',
      '$50',
    ]);
    expect(extraerCifras('Son $1.500.000. Y 3 contratos.')).toEqual([
      '$1.500.000',
    ]);
  });
});

describe('cifrasPermitidas (valores en pesos enteros)', () => {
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
    expect(permitidas.has(1_500_000)).toBe(true);
    expect(permitidas.has(300_000)).toBe(true);
    expect(permitidas.has(7_777_777)).toBe(false);
    expect(permitidas.has(9_999)).toBe(false);
  });

  it('un saldo negativo permite su valor sin signo', () => {
    const permitidas = cifrasPermitidas(
      [{ ok: true, datos: { saldo_cop: '-$2.000' } }],
      '',
    );
    expect(permitidas.has(2_000)).toBe(true);
  });

  it('también permite lo que escribió la persona en su mensaje, en cualquier forma', () => {
    expect(
      cifrasPermitidas([], 'Tengo $2.000.000 ¿alcanza?').has(2_000_000),
    ).toBe(true);
    expect(cifrasPermitidas([], 'Tengo 2 millones').has(2_000_000)).toBe(true);
    expect(cifrasPermitidas([], 'pago 800 mil al mes').has(800_000)).toBe(true);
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
  const filtrar = (texto: string, mensajeUsuario = 'hola') =>
    filtrarRespuesta({ texto, resultados, mensajeUsuario });

  describe('permitido: coincide por VALOR con un *_cop o con lo que escribió la persona', () => {
    it.each([
      'Te deben $1.500.000.',
      'Te deben 1.500.000 pesos.',
      'Son 1.500.000',
      'Son COP 1.500.000',
      'Son 1500000 pesos',
      'Son 1,5 millones',
      'Son $1500000',
    ])('"%s"', (texto) => {
      expect(filtrar(texto).cifrasInvalidas).toEqual([]);
      expect(filtrar(texto).texto).toBe(texto);
    });

    it('una cifra que dijo el usuario en su mensaje pasa (con "$", en pesos o en millones)', () => {
      for (const [texto, mensaje] of [
        ['Con $2.000.000 sí te alcanza.', 'Tengo $2.000.000'],
        ['Con 2 millones sí te alcanza.', 'Tengo $2.000.000'],
        ['Con 2.000.000 pesos sí te alcanza.', 'Tengo 2 millones'],
      ]) {
        expect(
          filtrarRespuesta({ texto, resultados: [], mensajeUsuario: mensaje })
            .cifrasInvalidas,
        ).toEqual([]);
      }
    });
  });

  describe('rechazado: sin respaldo en los *_cop ni en el mensaje', () => {
    it.each([
      ['Te deben $9.999.999.', '$9.999.999'],
      ['Te deben 1.600.000 pesos.', '1.600.000 pesos'],
      ['Son 2 millones.', '2 millones'],
      ['Son 800 mil.', '800 mil'],
      ['Son COP 900.000.', 'COP 900.000'],
      ['Son 1600000 pesos.', '1600000 pesos'],
      ['Son 1,6 millones.', '1,6 millones'],
      ['Son 1.600.000.', '1.600.000'],
    ])('"%s"', (texto, cifra) => {
      expect(filtrar(texto).cifrasInvalidas).toEqual([cifra]);
    });

    it('reporta solo las inválidas, aunque haya válidas en la misma frase', () => {
      expect(
        filtrar('Te deben $1.500.000 y además 2 millones.').cifrasInvalidas,
      ).toEqual(['2 millones']);
    });

    it('la cifra de un resultado de otro mensaje no cuenta: solo valen los de este', () => {
      expect(
        filtrarRespuesta({
          texto: 'Son $1.500.000.',
          resultados: [],
          mensajeUsuario: 'saldo',
        }).cifrasInvalidas,
      ).toEqual(['$1.500.000']);
    });
  });

  describe('no se marca como cifra', () => {
    it.each([
      'Eso fue en 2026.',
      'Lo dice el artículo 18.',
      'Aplica el numeral 7 del artículo 22.',
      'Tienes 3 meses.',
      'Tienes 5 días hábiles.',
      'Sube máximo el 30%.',
      'Vence el 15 de marzo de 2026.',
      'Hay 120 contratos.',
    ])('"%s"', (texto) => {
      expect(filtrar(texto).cifrasInvalidas).toEqual([]);
    });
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
