import { TipoDocumentoIdentidad } from '@prisma/client';
import {
  digitoDeVerificacion,
  documentoCompleto,
  documentoDeQuienArrienda,
  elMismoDocumento,
  mismoNumeroOtroTipo,
  normalizarDocumento,
  queDocumentoEs,
} from './documento-identidad.util';

describe('Documento de identidad (BK4 J5)', () => {
  const acepta = (
    tipo: TipoDocumentoIdentidad,
    casos: Record<string, string>,
  ) => {
    for (const [escrito, guardado] of Object.entries(casos)) {
      expect([escrito, normalizarDocumento(tipo, escrito)]).toEqual([
        escrito,
        guardado,
      ]);
    }
  };
  const rechaza = (tipo: TipoDocumentoIdentidad, casos: string[]) => {
    for (const escrito of casos) {
      let error: unknown;
      try {
        normalizarDocumento(tipo, escrito);
      } catch (e) {
        error = e;
      }
      expect([escrito, error]).toEqual([
        escrito,
        expect.objectContaining({
          status: 400,
          response: expect.objectContaining({
            codigo: 'DOCUMENTO_INVALIDO',
          }) as object,
        }),
      ]);
    }
  };

  it.each(['CC', 'CE', 'PPT'] as const)('%s: solo números', (tipo) => {
    acepta(tipo, {
      '1.032.456.789': '1032456789',
      ' 52 123 456 ': '52123456',
      '12345': '12345',
    });
    rechaza(tipo, ['', '1234', 'AB12345', '52123456A', '900123456-8', '٣٤٥٦٧']);
  });

  it('la cédula no pasa de 10 números; un permiso, de 15', () => {
    rechaza('CC', ['12345678901']);
    rechaza('CE', ['12345678901']);
    acepta('PPT', { '123456789012345': '123456789012345' });
    rechaza('PPT', ['1234567890123456']);
  });

  it('pasaporte: letras y números', () => {
    acepta('PASAPORTE', { 'ab 123-456': 'AB123456', '12345': '12345' });
    rechaza('PASAPORTE', ['AB12', 'AÑ12345', 'AB_12345', 'A'.repeat(21)]);
  });

  describe('NIT', () => {
    it('calcula el dígito de verificación', () => {
      // Públicos: Bancolombia, Ecopetrol, DIAN y Banco de Bogotá.
      expect(
        ['890903938', '899999068', '800197268', '860002964'].map(
          digitoDeVerificacion,
        ),
      ).toEqual([8, 1, 4, 4]);
    });

    it('el mismo NIT escrito de varias maneras se guarda igual', () => {
      acepta('NIT', {
        '890.903.938-8': '890903938-8',
        '890903938-8': '890903938-8',
        ' 890903938 - 8 ': '890903938-8',
        '8909039388': '890903938-8',
        '890 903 938 8': '890903938-8',
      });
    });

    it('lo guardado se puede volver a enviar', () => {
      const guardado = normalizarDocumento(
        'NIT',
        `80.123.456-${digitoDeVerificacion('80123456')}`,
      );
      expect(normalizarDocumento('NIT', guardado)).toBe(guardado);
    });

    it('el de una persona es su cédula con el dígito: sin guion solo si no hay duda', () => {
      const de = (base: string) => `${digitoDeVerificacion(base)}`;
      acepta('NIT', {
        [`1.032.456.789-${de('1032456789')}`]: `1032456789-${de('1032456789')}`,
        [`1032456789${de('1032456789')}`]: `1032456789-${de('1032456789')}`,
        [`80123456-${de('80123456')}`]: `80123456-${de('80123456')}`,
      });
      // Podría ser una cédula de 8 con su dígito, o un NIT de 9 sin él.
      rechaza('NIT', [`80123456${de('80123456')}`]);
    });

    it('con el dígito equivocado, sin él, o con letras no pasa', () => {
      rechaza('NIT', [
        '890903938-7',
        '8909039387',
        '890903938',
        '1032456789',
        '52123456',
        '12345-1',
        'A90903938-8',
        '',
        '0890903938-8',
      ]);
    });
  });

  it('sin tipo es cédula de ciudadanía; sin número no es nada', () => {
    expect(queDocumentoEs('123', null)).toBe('CC');
    expect(queDocumentoEs('123', 'CE')).toBe('CE');
    expect(queDocumentoEs(null, 'CE')).toBeNull();
    expect(queDocumentoEs(undefined, 'CE')).toBeNull();
    expect(queDocumentoEs('', null)).toBeNull();
  });

  it('se escribe completo', () => {
    expect(documentoCompleto(null, '52123456')).toBe(
      'cédula de ciudadanía n.º 52123456',
    );
    expect(documentoCompleto('CC', '52123456')).toBe(
      'cédula de ciudadanía n.º 52123456',
    );
    expect(documentoCompleto('CE', '345678')).toBe(
      'cédula de extranjería n.º 345678',
    );
    expect(documentoCompleto('PPT', '4567890')).toBe(
      'permiso por protección temporal n.º 4567890',
    );
    expect(documentoCompleto('PASAPORTE', 'AB12345')).toBe(
      'pasaporte n.º AB12345',
    );
    expect(documentoCompleto('NIT', '890903938-8')).toBe('NIT n.º 890903938-8');
  });

  it('de quien arrienda y nunca dijo el tipo, no lo asegura: pudo escribir un NIT', () => {
    expect(documentoDeQuienArrienda(null, ' 900.123.456-8 ')).toBe(
      'cédula o NIT n.º 900.123.456-8',
    );
    expect(documentoDeQuienArrienda('NIT', '890903938-8')).toBe(
      'NIT n.º 890903938-8',
    );
  });

  it('la identidad es tipo y número, y sin número nadie es la misma persona', () => {
    const cc = { numero: '123456', tipo: null };
    const ce = { numero: '123456', tipo: 'CE' } as const;
    const nadie = { numero: null, tipo: null };
    expect(elMismoDocumento(cc, { ...cc, tipo: 'CC' })).toBe(true);
    expect(elMismoDocumento(cc, ce)).toBe(false);
    expect(elMismoDocumento(nadie, nadie)).toBe(false);
    expect(mismoNumeroOtroTipo(cc, ce)).toBe(true);
    expect(mismoNumeroOtroTipo(cc, { ...cc, tipo: 'CC' })).toBe(false);
    expect(mismoNumeroOtroTipo(ce, { numero: '999999', tipo: 'CC' })).toBe(
      false,
    );
    expect(mismoNumeroOtroTipo(nadie, nadie)).toBe(false);
    const nit = { numero: '890903938-8', tipo: 'NIT' } as const;
    expect(elMismoDocumento(nit, { ...nit, numero: '8909039388' })).toBe(true);
    expect(mismoNumeroOtroTipo(nit, { ...nit, tipo: 'CC' })).toBe(true);
  });
});
