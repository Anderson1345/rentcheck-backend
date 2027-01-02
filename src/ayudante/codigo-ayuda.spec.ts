import { generarCodigoDeAyuda, huellaDeAyuda } from './codigo-ayuda';

describe('El código para ayudar (BK4 J3)', () => {
  it('se reconoce como lo escriba la persona, y nunca se repite', () => {
    const codigos = Array.from({ length: 200 }, generarCodigoDeAyuda);
    expect(new Set(codigos).size).toBe(200);
    for (const codigo of codigos) {
      const huella = huellaDeAyuda(codigo);
      expect(huella).toMatch(/^[0-9a-f]{64}$/);
      for (const escrito of [
        codigo.toLowerCase(),
        codigo.replaceAll('-', ''),
        codigo.replaceAll('-', ' '),
        codigo.slice(3),
      ]) {
        expect(huellaDeAyuda(escrito)).toBe(huella);
      }
    }
  });

  it.each(['', 'AY', 'RC-ABCD-EFGH', 'AY-1111-2222-3333-4444', 'x'.repeat(99)])(
    '%j no tiene forma de código',
    (malo) => expect(huellaDeAyuda(malo)).toBeNull(),
  );
});
