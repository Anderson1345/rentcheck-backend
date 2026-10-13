import { paginaVerificacionPazYSalvo } from './verificacion-html';

const AUTENTICO = {
  anulado: false,
  etiqueta: 'PS-000045',
  fecha_corte: new Date('2026-10-12T00:00:00Z'),
  hash_sha256: 'b'.repeat(64),
};

describe('paginaVerificacionPazYSalvo', () => {
  it('auténtico: estado, número, fecha de corte y huella', () => {
    const html = paginaVerificacionPazYSalvo(AUTENTICO);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('lang="es"');
    expect(html).toContain('Auténtico');
    expect(html).toContain('PS-000045');
    expect(html).toContain('12 de octubre de 2026');
    expect(html).toContain('b'.repeat(64));
    expect(html).toContain('SHA-256');
  });

  it('no muestra montos ni períodos de pago', () => {
    const html = paginaVerificacionPazYSalvo(AUTENTICO);
    expect(html).not.toContain('$');
    expect(html).not.toMatch(/Monto|Período/);
  });

  it('anulado: lo dice y no dice "Auténtico" como estado', () => {
    const html = paginaVerificacionPazYSalvo({ ...AUTENTICO, anulado: true });
    expect(html).toContain('Anulado');
    expect(html).not.toContain('Paz y salvo auténtico');
    expect(html).toContain('PS-000045');
  });

  it('no encontrado: sin ningún dato', () => {
    const html = paginaVerificacionPazYSalvo(null);
    expect(html).toContain('No encontrado');
    expect(html).not.toContain('PS-0');
    expect(html).not.toContain('SHA-256');
  });

  it('escapa lo que viene de datos y no usa scripts ni recursos externos', () => {
    const html = paginaVerificacionPazYSalvo({
      ...AUTENTICO,
      etiqueta: '<img src=x onerror=alert(1)>',
      hash_sha256: '"><script>1</script>',
    });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>1');
    for (const pagina of [html, paginaVerificacionPazYSalvo(null)]) {
      expect(pagina).not.toMatch(/<script/i);
      expect(pagina).not.toMatch(/https?:\/\//i);
      expect(pagina).toContain('name="robots" content="noindex');
    }
  });
});
