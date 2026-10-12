import { TipoDocumentoEmitido } from '@prisma/client';
import {
  ALFABETO_CODIGO,
  esCodigoVerificacionValido,
  etiquetaDocumento,
  generarCodigoVerificacion,
  LARGO_CODIGO,
  normalizarCodigoVerificacion,
  rutaDeDocumento,
  URL_PUBLICA_POR_DEFECTO,
  urlVerificacion,
} from './recibo.util';

describe('etiquetaDocumento', () => {
  it('el recibo lleva "R-" y 6 dígitos con ceros', () => {
    expect(etiquetaDocumento(TipoDocumentoEmitido.RECIBO, 1)).toBe('R-000001');
    expect(etiquetaDocumento(TipoDocumentoEmitido.RECIBO, 123)).toBe(
      'R-000123',
    );
    expect(etiquetaDocumento(TipoDocumentoEmitido.RECIBO, 999999)).toBe(
      'R-999999',
    );
  });

  it('más de 6 dígitos no se recorta', () => {
    expect(etiquetaDocumento(TipoDocumentoEmitido.RECIBO, 1234567)).toBe(
      'R-1234567',
    );
  });

  it('el paz y salvo (N1-B2) ya tiene su propio prefijo', () => {
    expect(etiquetaDocumento(TipoDocumentoEmitido.PAZ_Y_SALVO, 7)).toBe(
      'PS-000007',
    );
  });
});

describe('generarCodigoVerificacion', () => {
  it('tiene el largo esperado y solo caracteres del alfabeto sin ambigüedades', () => {
    for (let i = 0; i < 200; i += 1) {
      const codigo = generarCodigoVerificacion();
      expect(codigo).toHaveLength(LARGO_CODIGO);
      for (const caracter of codigo) {
        expect(ALFABETO_CODIGO).toContain(caracter);
      }
      expect(codigo).not.toMatch(/[IO01]/);
    }
  });

  it('da al menos 80 bits de aleatoriedad (alfabeto de 32 símbolos × largo)', () => {
    expect(ALFABETO_CODIGO).toHaveLength(32);
    expect(Math.log2(32) * LARGO_CODIGO).toBeGreaterThanOrEqual(80);
  });

  it('no se repite: 5000 códigos distintos', () => {
    const vistos = new Set<string>();
    for (let i = 0; i < 5000; i += 1) {
      vistos.add(generarCodigoVerificacion());
    }
    expect(vistos.size).toBe(5000);
  });

  it('usa todo el alfabeto de forma pareja (sin sesgo evidente)', () => {
    const conteo = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) {
      for (const caracter of generarCodigoVerificacion()) {
        conteo.set(caracter, (conteo.get(caracter) ?? 0) + 1);
      }
    }
    expect(conteo.size).toBe(32);
    // 80 000 caracteres / 32 símbolos = 2 500 esperados por símbolo.
    for (const veces of conteo.values()) {
      expect(veces).toBeGreaterThan(2200);
      expect(veces).toBeLessThan(2800);
    }
  });

  it('no deriva del número ni del pago: cada llamada es independiente de sus argumentos', () => {
    expect(generarCodigoVerificacion.length).toBe(0);
  });
});

describe('formato del código de verificación', () => {
  it('acepta uno válido y lo normaliza a mayúsculas', () => {
    const codigo = generarCodigoVerificacion();
    expect(esCodigoVerificacionValido(codigo)).toBe(true);
    expect(normalizarCodigoVerificacion(codigo.toLowerCase())).toBe(codigo);
  });

  it.each([
    '',
    'ABC',
    'A'.repeat(LARGO_CODIGO - 1),
    'A'.repeat(LARGO_CODIGO + 1),
    '0'.repeat(LARGO_CODIGO),
    'I'.repeat(LARGO_CODIGO),
    'ABCDEFGHJKLMNPQRSTU!',
    '../../etc/passwd',
    "A'; DROP TABLE x;--",
  ])('rechaza %p', (texto) => {
    expect(esCodigoVerificacionValido(texto)).toBe(false);
  });
});

describe('urlVerificacion', () => {
  const original = process.env.URL_PUBLICA_BACKEND;
  afterEach(() => {
    if (original === undefined) {
      delete process.env.URL_PUBLICA_BACKEND;
    } else {
      process.env.URL_PUBLICA_BACKEND = original;
    }
  });

  it('sin la variable usa la URL pública de producción', () => {
    delete process.env.URL_PUBLICA_BACKEND;
    expect(URL_PUBLICA_POR_DEFECTO).toBe(
      'https://rentcheck-backend-9zb6.onrender.com',
    );
    expect(urlVerificacion('ABCDEFGHJKLMNPQRSTUV')).toBe(
      'https://rentcheck-backend-9zb6.onrender.com/verificar/recibo/ABCDEFGHJKLMNPQRSTUV',
    );
  });

  it('con la variable usa esa base, sin barra final ni espacios', () => {
    process.env.URL_PUBLICA_BACKEND = '  https://api.ejemplo.test/ ';
    expect(urlVerificacion('XYZ')).toBe(
      'https://api.ejemplo.test/verificar/recibo/XYZ',
    );
  });

  it('una variable vacía cuenta como ausente', () => {
    process.env.URL_PUBLICA_BACKEND = '   ';
    expect(urlVerificacion('XYZ')).toBe(
      `${URL_PUBLICA_POR_DEFECTO}/verificar/recibo/XYZ`,
    );
  });
});

describe('rutaDeDocumento', () => {
  it('es del servidor: recibos/{arrendador}/recibo-{número}-{huella corta}.pdf', () => {
    expect(
      rutaDeDocumento(
        'arr-1',
        TipoDocumentoEmitido.RECIBO,
        42,
        'abcdef0123456789',
      ),
    ).toBe('recibos/arr-1/recibo-000042-abcdef0123.pdf');
  });
});
