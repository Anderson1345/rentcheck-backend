import { ENTRADAS_BASE_LEGAL } from './base-legal.datos';
import { buscarBaseLegal } from './buscar-base-legal';
import { formatearBaseLegalParaModelo } from './formatear-base-legal';
import { validarEntradasBaseLegal } from './validar-base-legal';

describe('ENTRADAS_BASE_LEGAL', () => {
  it('(a) valida la integridad de las entradas reales', () => {
    expect(() => validarEntradasBaseLegal(ENTRADAS_BASE_LEGAL)).not.toThrow();
  });

  it('(b) contiene exactamente veintinueve ids únicos', () => {
    const ids = ENTRADAS_BASE_LEGAL.map((entrada) => entrada.id);

    expect(ENTRADAS_BASE_LEGAL).toHaveLength(29);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('(x) exige 29 ids únicos y resúmenes de máximo 600 caracteres', () => {
    const ids = ENTRADAS_BASE_LEGAL.map((entrada) => entrada.id);

    expect(ENTRADAS_BASE_LEGAL).toHaveLength(29);
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      ENTRADAS_BASE_LEGAL.every((entrada) => entrada.resumen.length <= 600),
    ).toBe(true);
  });

  it('(c) marca todas las entradas como verificadas', () => {
    expect(
      ENTRADAS_BASE_LEGAL.every((entrada) => entrada.estado === 'VERIFICADA'),
    ).toBe(true);
  });

  it('(d) oculta el tope del canon al rol inquilino', () => {
    const resultados = buscarBaseLegal('tope legal del canon', {
      rol: 'INQUILINO',
    });

    expect(resultados.map((entrada) => entrada.id)).not.toContain(
      'ley820-art18-tope-canon',
    );
  });

  it('(e) devuelve primero el tope del canon para el rol arrendador', () => {
    const resultados = buscarBaseLegal('tope del canon', {
      rol: 'ARRENDADOR',
    });

    expect(resultados[0]?.id).toBe('ley820-art18-tope-canon');
  });

  it('(f) encuentra terminación del inquilino con una consulta de preaviso', () => {
    const resultados = buscarBaseLegal(
      'cuántos meses de preaviso necesito para irme',
      { rol: 'INQUILINO' },
    );
    const ids = resultados.map((entrada) => entrada.id);
    const idsEsperados = [
      'ley820-art24-num4-terminacion-anticipada-inquilino',
      'ley820-art24-num5-terminacion-vencimiento-inquilino',
    ];
    const primerosDos = ids.slice(0, 2);

    expect(primerosDos).toHaveLength(2);
    expect(primerosDos.every((id) => id.startsWith('ley820-art24-'))).toBe(
      true,
    );
    expect(new Set(primerosDos)).toEqual(new Set(idsEsperados));
  });

  it('(g) encuentra primero el reajuste al buscar por canon e IPC', () => {
    const resultados = buscarBaseLegal('aumentar el canon con el IPC', {
      rol: 'ARRENDADOR',
    });

    expect(resultados[0]?.id).toBe('ley820-art20-reajuste');
  });

  it('(h) no devuelve coincidencias para consultas sin relación', () => {
    expect(buscarBaseLegal('receta de arepas', { rol: 'ARRENDADOR' })).toEqual(
      [],
    );
    expect(buscarBaseLegal('receta de arepas', { rol: 'INQUILINO' })).toEqual(
      [],
    );
  });

  it('(i) formatea un resultado real con norma y fuente', () => {
    const resultado = buscarBaseLegal('tope del canon', {
      rol: 'ARRENDADOR',
    });
    const texto = formatearBaseLegalParaModelo(resultado);

    expect(texto).toContain('Ley 820 de 2003, art.');
    expect(texto).toContain(
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    );
  });

  it('(j) encuentra terminación por el arrendador al buscar cómo sacar a alguien', () => {
    const resultados = buscarBaseLegal('me quieren sacar del apartamento', {
      rol: 'INQUILINO',
    });
    const ids = resultados.map((entrada) => entrada.id);

    expect(ids).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^ley820-art22-num[78]-terminacion-(prorroga|vencimiento)$/,
        ),
      ]),
    );
  });

  it('(k) limita la consulta de cobro al arrendador y devuelve primero el tope', () => {
    const resultadosArrendador = buscarBaseLegal(
      'cuánto puedo cobrar de arriendo',
      { rol: 'ARRENDADOR' },
    );
    const resultadosInquilino = buscarBaseLegal(
      'cuánto puedo cobrar de arriendo',
      { rol: 'INQUILINO' },
    );

    expect(resultadosArrendador[0]?.id).toBe('ley820-art18-tope-canon');
    expect(resultadosInquilino.map((entrada) => entrada.id)).not.toContain(
      'ley820-art18-tope-canon',
    );
  });

  it('(l) encuentra primero la regla sobre subarrendar una habitación', () => {
    const resultados = buscarBaseLegal('puedo subarrendar una habitación', {
      rol: 'INQUILINO',
    });

    expect(resultados[0]?.id).toBe('ley820-art17-subarriendo-cesion');
  });

  it('(m) encuentra primero el descuento por reparaciones del arriendo', () => {
    const resultados = buscarBaseLegal('descontar reparaciones del arriendo', {
      rol: 'INQUILINO',
    });

    expect(resultados[0]?.id).toBe('ley820-art27-descuento-reparaciones');
  });

  it('(n) encuentra primero las garantías por servicios públicos', () => {
    const resultados = buscarBaseLegal(
      'me exigen garantía por los servicios públicos',
      { rol: 'INQUILINO' },
    );

    expect(resultados[0]?.id).toBe('ley820-art15-servicios-publicos');
  });

  it('(o) encuentra primero la consignación si el arrendador no recibe', () => {
    const resultados = buscarBaseLegal(
      'el arrendador se niega a recibir el pago, consignación',
      { rol: 'INQUILINO' },
    );

    expect(resultados[0]?.id).toBe('ley820-art10-consignacion-extrajudicial');
  });

  it('(p) encuentra primero la multa por no entregar copia del contrato', () => {
    const resultados = buscarBaseLegal(
      'multa por no entregar copia del contrato',
      { rol: 'ARRENDADOR' },
    );

    expect(resultados[0]?.id).toBe('ley820-art8-obligaciones-arrendador');
  });

  it('(r) encuentra primero las obligaciones del arrendatario', () => {
    const resultados = buscarBaseLegal('obligaciones del arrendatario', {
      rol: 'INQUILINO',
    });

    expect(resultados[0]?.id).toBe('ley820-art9-obligaciones-arrendatario');
  });

  it('(s) encuentra primero el cobro ejecutivo de deuda de arriendo', () => {
    const resultados = buscarBaseLegal('cobro ejecutivo de deuda de arriendo', {
      rol: 'ARRENDADOR',
    });

    expect(resultados[0]?.id).toBe('ley820-art14-cobro-ejecutivo');
  });

  it('(t) encuentra primero el canon en dólares', () => {
    const resultados = buscarBaseLegal('canon en dólares', {
      rol: 'ARRENDADOR',
    });

    expect(resultados[0]?.id).toBe('ley820-art19-moneda-extranjera');
  });

  it('(u) encuentra primero las causales del arrendador por mora y subarriendo', () => {
    const resultados = buscarBaseLegal('causales mora subarriendo', {
      rol: 'ARRENDADOR',
    });

    expect(resultados[0]?.id).toBe('ley820-art22-num1-6-causales-arrendador');
  });

  it('(v) encuentra primero las causales del inquilino por servicios suspendidos', () => {
    const resultados = buscarBaseLegal(
      'servicios públicos suspendidos causales',
      { rol: 'INQUILINO' },
    );

    expect(resultados[0]?.id).toBe('ley820-art24-num1-3-causales-inquilino');
  });

  it('(w) separa la entrada de reajuste por rol y mantiene la visibilidad', () => {
    const consulta = 'reajuste anual del canon con el IPC';
    const resultadosInquilino = buscarBaseLegal(consulta, {
      rol: 'INQUILINO',
    });
    const resultadosArrendador = buscarBaseLegal(consulta, {
      rol: 'ARRENDADOR',
    });

    expect(resultadosInquilino[0]?.id).toBe('ley820-art20-reajuste-inquilino');
    expect(resultadosInquilino.map((entrada) => entrada.id)).not.toContain(
      'ley820-art20-reajuste',
    );
    expect(resultadosInquilino.map((entrada) => entrada.id)).not.toContain(
      'ley820-art18-tope-canon',
    );
    expect(resultadosArrendador[0]?.id).toBe('ley820-art20-reajuste');
    expect(resultadosArrendador.map((entrada) => entrada.id)).not.toContain(
      'ley820-art20-reajuste-inquilino',
    );
  });

  it('(y) encuentra primero las nuevas entradas por sus consultas', () => {
    const casos: Array<[string, 'ARRENDADOR' | 'INQUILINO', string]> = [
      ['contrato verbal o escrito', 'INQUILINO', 'ley820-art3-forma-contrato'],
      [
        'duración del contrato un año',
        'INQUILINO',
        'ley820-art5-termino-contrato',
      ],
      [
        'comprobante de pago del arriendo',
        'INQUILINO',
        'ley820-art11-comprobante-pago',
      ],
      [
        'dirección para notificaciones',
        'INQUILINO',
        'ley820-art12-notificaciones',
      ],
      ['terminar de mutuo acuerdo', 'INQUILINO', 'ley820-art21-mutuo-acuerdo'],
      [
        'matrícula de arrendador',
        'ARRENDADOR',
        'ley820-art28-31-matricula-arrendadores',
      ],
      [
        'multas de la alcaldía',
        'INQUILINO',
        'ley820-art33-34-autoridad-sanciones',
      ],
    ];

    for (const [consulta, rol, idEsperado] of casos) {
      expect(buscarBaseLegal(consulta, { rol })[0]?.id).toBe(idEsperado);
    }
  });

  it('(z) incluye los requisitos de indemnización entre los tres primeros', () => {
    const resultados = buscarBaseLegal(
      'indemnización consignar preaviso inquilino',
      { rol: 'INQUILINO' },
    );

    expect(resultados.slice(0, 3).map((entrada) => entrada.id)).toContain(
      'ley820-art25-requisitos-preaviso-arrendatario',
    );
  });

  it.each([
    [
      'ARRENDADOR',
      '¿Con cuánta anticipación debo avisar si no quiero renovar el contrato?',
      'ley820-art22-num7-terminacion-prorroga',
    ],
    [
      'ARRENDADOR',
      'preaviso no renovación',
      'ley820-art22-num7-terminacion-prorroga',
    ],
    [
      'ARRENDADOR',
      'terminación unilateral del contrato',
      'ley820-art22-num7-terminacion-prorroga',
    ],
    [
      'INQUILINO',
      '¿Puedo irme antes de que termine el contrato?',
      'ley820-art3-forma-contrato',
    ],
    ['ARRENDADOR', '¿Me pueden pedir depósito?', 'ley820-art16-depositos'],
    ['INQUILINO', '¿Me pueden pedir depósito?', 'ley820-art16-depositos'],
    ['ARRENDADOR', '¿Cuánto puedo subir el arriendo?', 'ley820-art20-reajuste'],
  ] as const)(
    'encuentra primero %s para la pregunta «%s»',
    (rol, consulta, idEsperado) => {
      expect(buscarBaseLegal(consulta, { rol })[0]?.id).toBe(idEsperado);
    },
  );

  it('mantiene los mismos resultados para la consulta sobre subir el arriendo', () => {
    expect(
      buscarBaseLegal('¿Cuánto puedo subir el arriendo?', {
        rol: 'ARRENDADOR',
      }).map((entrada) => entrada.id),
    ).toEqual([
      'ley820-art20-reajuste',
      'ley820-art14-cobro-ejecutivo',
      'ley820-art11-comprobante-pago',
    ]);
  });
});
