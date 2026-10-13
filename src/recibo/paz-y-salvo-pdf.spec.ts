import { TipoDocumentoEmitido } from '@prisma/client';
import {
  cantidadDeRectangulos,
  textoDelPdf,
  textoVisibleDelPdf,
} from '../../test/helpers/texto-pdf.helper';
import { construirPdfPazYSalvo, DatosPdfPazYSalvo } from './paz-y-salvo-pdf';
import { matrizQr } from './qr.util';
import { urlVerificacion } from './recibo.util';

const CODIGO = 'ABCDEFGHJKLMNPQRSTUV';
const URL_VERIFICACION =
  'https://rentcheck-backend-9zb6.onrender.com/verificar/paz-y-salvo/ABCDEFGHJKLMNPQRSTUV';

function datos(extra: Partial<DatosPdfPazYSalvo> = {}): DatosPdfPazYSalvo {
  return {
    etiqueta: 'PS-000045',
    numero: 45,
    emitido_en: new Date('2026-10-12T17:00:00Z'),
    fecha_corte: new Date('2026-10-12T00:00:00Z'),
    arrendador_nombre: 'Marta Ríos Gómez',
    inquilino_nombre: 'Camilo Andrés Pardo',
    inmueble_direccion: 'Calle 45 # 12-30',
    unidad_nombre: 'Apto 302',
    codigo_verificacion: CODIGO,
    url_verificacion: URL_VERIFICACION,
    ...extra,
  };
}

describe('urlVerificacion por tipo de documento', () => {
  const original = process.env.URL_PUBLICA_BACKEND;
  afterEach(() => {
    if (original === undefined) {
      delete process.env.URL_PUBLICA_BACKEND;
    } else {
      process.env.URL_PUBLICA_BACKEND = original;
    }
  });

  it('el paz y salvo apunta a /verificar/paz-y-salvo/ y el recibo sigue igual', () => {
    delete process.env.URL_PUBLICA_BACKEND;
    expect(urlVerificacion(CODIGO, TipoDocumentoEmitido.PAZ_Y_SALVO)).toBe(
      URL_VERIFICACION,
    );
    expect(urlVerificacion(CODIGO, TipoDocumentoEmitido.RECIBO)).toBe(
      `https://rentcheck-backend-9zb6.onrender.com/verificar/recibo/${CODIGO}`,
    );
    expect(urlVerificacion(CODIGO)).toBe(
      `https://rentcheck-backend-9zb6.onrender.com/verificar/recibo/${CODIGO}`,
    );
  });
});

describe('construirPdfPazYSalvo', () => {
  it('es un PDF válido que empieza con %PDF y termina con %%EOF', async () => {
    const pdf = await construirPdfPazYSalvo(datos());
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.subarray(-6).toString('latin1')).toContain('%%EOF');
  });

  it('trae el título, el número, la fecha de corte y los datos del contrato', async () => {
    const texto = textoDelPdf(await construirPdfPazYSalvo(datos()));
    expect(texto).toContain('Paz y salvo de cánones de arrendamiento');
    expect(texto).toContain('PS-000045');
    expect(texto).toContain('12 de octubre de 2026');
    expect(texto).toContain('Marta Ríos Gómez');
    expect(texto).toContain('Camilo Andrés Pardo');
    expect(texto).toContain('Apto 302');
    expect(texto).toContain('Calle 45 # 12-30');
  });

  it('dice lo que certifica y lo que no', async () => {
    const texto = textoDelPdf(await construirPdfPazYSalvo(datos()));
    expect(texto).toContain(
      'A la fecha de corte, según los registros de RentCheck, el inquilino no tiene cánones de arrendamiento vencidos ni pendientes de revisión en este contrato',
    );
    expect(texto).toContain(
      'Este documento no certifica servicios públicos, cuotas de administración, daños ni depósito de garantía.',
    );
    expect(texto).toContain(
      'Constancia generada por RentCheck; no es factura electrónica ni documento equivalente.',
    );
  });

  it('muestra el enlace y el código de verificación', async () => {
    const texto = textoDelPdf(await construirPdfPazYSalvo(datos()));
    expect(texto).toContain(URL_VERIFICACION);
    expect(texto).toContain(CODIGO);
  });

  it('dibuja el QR del enlace con rectángulos', async () => {
    const oscuros = matrizQr(URL_VERIFICACION).flat().filter(Boolean).length;
    const pdf = await construirPdfPazYSalvo(datos());
    expect(cantidadDeRectangulos(pdf)).toBeGreaterThanOrEqual(oscuros + 1);
    expect(cantidadDeRectangulos(pdf)).toBeLessThanOrEqual(oscuros + 12);
  });

  it('no lleva cédula, referencia de pago ni montos', async () => {
    const texto = textoVisibleDelPdf(await construirPdfPazYSalvo(datos()));
    expect(texto).not.toMatch(/REF-[0-9A-Z]{5}-[0-9A-Z]{5}/);
    expect(texto).not.toMatch(/c[eé]dula/i);
    expect(texto).not.toMatch(/\$\d/);
  });

  it('los textos largos no rompen el documento ni pasan de una página', async () => {
    const pdf = await construirPdfPazYSalvo(
      datos({
        arrendador_nombre: 'María de los Ángeles Fernanda '.repeat(6).trim(),
        inquilino_nombre: 'Juan Sebastián '.repeat(8).trim(),
        inmueble_direccion: 'Carrera 100 # 200-300 Torre 4 Apto 1203 '.repeat(
          4,
        ),
      }),
    );
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(
      (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length,
    ).toBe(1);
  });
});
