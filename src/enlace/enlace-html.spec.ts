import { type DatosDePagina, paginaEnlace, primerNombre } from './enlace-html';

const datos: DatosDePagina = {
  codigo: 'c'.repeat(43),
  pago: {
    estado: 'APROBADO',
    monto_centavos: 100_000_000,
    periodo: new Date('2026-10-01T00:00:00Z'),
    concepto: 'CANON',
    fecha_reportada: new Date('2026-10-03T00:00:00Z'),
    medio: 'EFECTIVO',
    recibido_por: null,
  },
  arrendador: 'Rosalba Quintanilla',
  inquilino: 'Fermin Zubizarreta',
  con_pdf: true,
  admite_respuesta: false,
  respondido: null,
};

describe('primerNombre', () => {
  it.each([
    ['María José Peña', 'María'],
    ["  D'Angelo  Ruiz ", "D'Angelo"],
    ['3114567890', null],
    ['ana@correo.com', null],
    ['<b>Ana</b>', null],
    ['', null],
    [null, null],
  ])('%s → %s', (completo, esperado) => {
    expect(primerNombre(completo)).toBe(esperado);
  });
});

describe('paginaEnlace', () => {
  it('dice el mes, el medio y quién recibió; sin nadie anotado, quien arrienda', () => {
    const html = paginaEnlace(datos);
    for (const texto of ['octubre de 2026', 'Efectivo', '$1.000.000']) {
      expect(html).toContain(texto);
    }
    expect(html).toContain('<dt>Quién recibió</dt><dd>Rosalba</dd>');
    expect(html).not.toContain('Quintanilla');
  });

  it('junto al PDF avisa que trae nombres y la dirección; sin PDF no', () => {
    const aviso =
      '<p class="nota">El PDF trae nombres y la dirección. No lo reenvíes a otras personas.</p>';
    expect(paginaEnlace(datos)).toContain(
      `Descargar el recibo (PDF)</a>\n${aviso}`,
    );
    expect(paginaEnlace({ ...datos, con_pdf: false })).not.toContain(
      'No lo reenvíes',
    );
  });

  it('un abono al saldo de antes no dice un mes', () => {
    const html = paginaEnlace({
      ...datos,
      pago: { ...datos.pago, concepto: 'SALDO_ANTERIOR' },
    });
    expect(html).toContain('Saldo de antes');
    expect(html).not.toContain('octubre de 2026</dd>\n<dt>Fecha');
  });

  it('una respuesta se muestra con el día y la hora de Bogotá, y desde dónde', () => {
    const respondido = {
      respuesta: 'NO_FUE_ASI' as const,
      en: new Date('2026-10-04T02:05:00Z'),
    };
    const desdeEnlace = paginaEnlace({
      ...datos,
      respondido: { ...respondido, desde_enlace: true },
    });
    expect(desdeEnlace).toContain('Se respondió desde el enlace');
    expect(desdeEnlace).toContain('No fue así');
    expect(desdeEnlace).toContain('3 de octubre de 2026, 9:05');
    expect(
      paginaEnlace({
        ...datos,
        respondido: { ...respondido, desde_enlace: false },
      }),
    ).toContain('Se respondió desde la cuenta de RentCheck');
  });
});
