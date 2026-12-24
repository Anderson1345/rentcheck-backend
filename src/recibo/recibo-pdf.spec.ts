import {
  cantidadDeRectangulos,
  textoDelPdf,
} from '../../test/helpers/texto-pdf.helper';
import { construirPdfRecibo, DatosPdfRecibo } from './recibo-pdf';
import { matrizQr } from './qr.util';

const URL_VERIFICACION =
  'https://rentcheck-backend-9zb6.onrender.com/verificar/recibo/ABCDEFGHJKLMNPQRSTUV';

function datos(extra: Partial<DatosPdfRecibo> = {}): DatosPdfRecibo {
  return {
    etiqueta: 'R-000123',
    numero: 123,
    emitido_en: new Date('2026-10-02T17:00:00Z'),
    arrendador_nombre: 'Marta Ríos Gómez',
    inquilino_nombre: 'Camilo Andrés Pardo',
    inmueble_direccion: 'Calle 45 # 12-30',
    unidad_nombre: 'Apto 302',
    periodo: new Date('2026-10-01T00:00:00Z'),
    concepto: 'CANON',
    monto_centavos: 150_000_000,
    fecha_reportada: new Date('2026-10-01T00:00:00Z'),
    medio: null,
    anotado_por: 'INQUILINO',
    entregado_por: null,
    recibido_por: null,
    url_verificacion: URL_VERIFICACION,
    ...extra,
  };
}

describe('construirPdfRecibo', () => {
  it('es un PDF válido que empieza con %PDF y termina con %%EOF', async () => {
    const pdf = await construirPdfRecibo(datos());
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.subarray(-6).toString('latin1')).toContain('%%EOF');
  });

  it('contiene el número del recibo y los datos del pago', async () => {
    const texto = textoDelPdf(await construirPdfRecibo(datos()));
    expect(texto).toContain('Recibo de pago');
    expect(texto).toContain('R-000123');
    expect(texto).toContain('Marta Ríos Gómez');
    expect(texto).toContain('Camilo Andrés Pardo');
    expect(texto).toContain('Apto 302');
    expect(texto).toContain('Calle 45 # 12-30');
    expect(texto).toContain('octubre de 2026');
    expect(texto).toContain('$1.500.000');
    expect(texto).toContain('2 de octubre de 2026'); // emisión y/o reporte
    expect(texto).toContain(URL_VERIFICACION);
  });

  it('trae la leyenda de que no es factura electrónica', async () => {
    const texto = textoDelPdf(await construirPdfRecibo(datos()));
    expect(texto).toContain(
      'Constancia generada por RentCheck del pago reportado por el inquilino y aprobado por el arrendador.',
    );
    expect(texto).toContain(
      'No es factura electrónica ni documento equivalente.',
    );
  });

  it('anotado por el arrendador: dice el medio, quién entregó y recibió, y no que lo reportó el inquilino', async () => {
    const texto = textoDelPdf(
      await construirPdfRecibo(
        datos({
          medio: 'EFECTIVO',
          anotado_por: 'ARRENDADOR',
          entregado_por: 'Una tía',
          recibido_por: 'Un vecino',
        }),
      ),
    );
    expect(texto).toContain('Efectivo');
    expect(texto).toContain('Una tía');
    expect(texto).toContain('Un vecino');
    expect(texto).toContain('Lo anotó el arrendador');
    expect(texto).toContain('del pago que anotó el arrendador');
    expect(texto).not.toContain('reportó');
  });

  it('no incluye la referencia de pago ni la cédula', async () => {
    const texto = textoDelPdf(await construirPdfRecibo(datos()));
    expect(texto).not.toMatch(/REF-[0-9A-Z]{5}-[0-9A-Z]{5}/);
    expect(texto).not.toMatch(/c[eé]dula/i);
    expect(texto).not.toMatch(/\bNIT\b/);
  });

  it('dibuja el QR con rectángulos: uno por módulo oscuro más el fondo blanco', async () => {
    const matriz = matrizQr(URL_VERIFICACION);
    const oscuros = matriz.flat().filter(Boolean).length;
    const pdf = await construirPdfRecibo(datos());
    // Módulos oscuros + fondo blanco del QR + (como mucho) unos pocos filetes del diseño.
    expect(cantidadDeRectangulos(pdf)).toBeGreaterThanOrEqual(oscuros + 1);
    expect(cantidadDeRectangulos(pdf)).toBeLessThanOrEqual(oscuros + 12);
  });

  it('los textos largos no rompen el documento', async () => {
    const pdf = await construirPdfRecibo(
      datos({
        arrendador_nombre: 'María de los Ángeles Fernanda '.repeat(6).trim(),
        inquilino_nombre: 'Juan Sebastián '.repeat(8).trim(),
        inmueble_direccion: 'Carrera 100 # 200-300 Torre 4 Apto 1203 '.repeat(
          4,
        ),
        medio: 'CONSIGNACION',
        entregado_por: 'Persona de nombre larguísimo '.repeat(3).slice(0, 80),
        recibido_por: 'Persona de nombre larguísimo '.repeat(3).slice(0, 80),
      }),
    );
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    // Una sola página: el diseño no desborda.
    expect(
      (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length,
    ).toBe(1);
  });

  it('un monto con céntimos o ceros se escribe en pesos con puntos', async () => {
    const texto = textoDelPdf(
      await construirPdfRecibo(datos({ monto_centavos: 99_900_000 })),
    );
    expect(texto).toContain('$999.000');
  });

  it('dos PDF del mismo recibo no son idénticos (pdfkit no es determinista): el hash se guarda, no se recalcula', async () => {
    const a = await construirPdfRecibo(datos());
    await new Promise((r) => setTimeout(r, 1100));
    const b = await construirPdfRecibo(datos());
    expect(a.equals(b)).toBe(false);
  });
});
