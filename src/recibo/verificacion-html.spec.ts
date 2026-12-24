import { escaparHtml, paginaVerificacion } from './verificacion-html';

const AUTENTICO = {
  anulado: false,
  etiqueta: 'R-000123',
  fecha_pago: new Date('2026-10-01T00:00:00Z'),
  monto_centavos: 150_000_000,
  periodo: new Date('2026-10-01T00:00:00Z'),
  concepto: 'CANON' as const,
  hash_sha256: 'a'.repeat(64),
};

describe('escaparHtml', () => {
  it('escapa los caracteres peligrosos', () => {
    expect(escaparHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
  });
});

describe('paginaVerificacion', () => {
  it('auténtico: estado, número, fecha del pago, monto, período y huella', () => {
    const html = paginaVerificacion(AUTENTICO);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('lang="es"');
    expect(html).toContain('Auténtico');
    expect(html).toContain('R-000123');
    expect(html).toContain('1 de octubre de 2026');
    expect(html).toContain('$1.500.000');
    expect(html).toContain('octubre de 2026');
    expect(html).toContain('a'.repeat(64));
    expect(html).toContain('SHA-256');
  });

  it('anulado: lo dice y no dice "Auténtico" como estado', () => {
    const html = paginaVerificacion({ ...AUTENTICO, anulado: true });
    expect(html).toContain('Anulado');
    expect(html).not.toContain('Recibo auténtico');
    expect(html).toContain('R-000123');
  });

  it('auténtico o anulado, dice qué prueba el código y qué no', () => {
    for (const anulado of [false, true]) {
      expect(paginaVerificacion({ ...AUTENTICO, anulado })).toContain(
        'Este código prueba que RentCheck emitió el recibo y que no se ha cambiado. No prueba que la plata haya cambiado de manos.',
      );
    }
  });

  it('no encontrado: sin ningún dato', () => {
    const html = paginaVerificacion(null);
    expect(html).toContain('No encontrado');
    expect(html).not.toContain('R-0');
    expect(html).not.toContain('$');
  });

  it('escapa el contenido que viene de datos', () => {
    const html = paginaVerificacion({
      ...AUTENTICO,
      etiqueta: '<img src=x onerror=alert(1)>',
      hash_sha256: '"><script>1</script>',
    });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>1');
    expect(html).toContain('&lt;img src=x');
  });

  it('no usa scripts ni recursos externos', () => {
    for (const html of [
      paginaVerificacion(AUTENTICO),
      paginaVerificacion(null),
    ]) {
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/https?:\/\//i);
      expect(html).toContain('name="robots" content="noindex');
    }
  });
});
