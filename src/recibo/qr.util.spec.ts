import qrcode from 'qrcode-generator';
import { matrizQr, ZONA_SILENCIO_MODULOS } from './qr.util';

describe('matrizQr', () => {
  const URL_81 =
    'https://rentcheck-backend-9zb6.onrender.com/verificar/recibo/ABCDEFGHJKLMNPQRSTUV';

  it('es cuadrada y su tamaño corresponde a la versión mínima que cabe (4·v + 17)', () => {
    // 81 bytes con corrección M caben en la versión 5 (capacidad 84): 37 módulos.
    expect(URL_81).toHaveLength(81);
    const matriz = matrizQr(URL_81);
    expect(matriz).toHaveLength(37);
    for (const fila of matriz) {
      expect(fila).toHaveLength(37);
    }
  });

  it('un texto corto usa una versión menor', () => {
    expect(matrizQr('https://x.test/a')).toHaveLength(25); // versión 2
  });

  it('codifica el texto pedido: es la matriz del estándar para ESE texto y cambia con él', () => {
    const referencia = qrcode(0, 'M');
    referencia.addData(URL_81, 'Byte');
    referencia.make();
    const matriz = matrizQr(URL_81);
    for (let f = 0; f < matriz.length; f += 1) {
      for (let c = 0; c < matriz.length; c += 1) {
        expect(matriz[f][c]).toBe(referencia.isDark(f, c));
      }
    }
    const otra = matrizQr(URL_81.replace('ABCD', 'ABCE'));
    expect(JSON.stringify(otra)).not.toBe(JSON.stringify(matriz));
  });

  it('tiene los tres patrones de posición en las esquinas (7×7 con borde oscuro)', () => {
    const matriz = matrizQr(URL_81);
    const n = matriz.length;
    for (const [f0, c0] of [
      [0, 0],
      [0, n - 7],
      [n - 7, 0],
    ]) {
      for (let i = 0; i < 7; i += 1) {
        expect(matriz[f0][c0 + i]).toBe(true);
        expect(matriz[f0 + 6][c0 + i]).toBe(true);
        expect(matriz[f0 + i][c0]).toBe(true);
        expect(matriz[f0 + i][c0 + 6]).toBe(true);
      }
      expect(matriz[f0 + 3][c0 + 3]).toBe(true); // centro oscuro
      expect(matriz[f0 + 1][c0 + 1]).toBe(false); // anillo claro
    }
  });

  it('la zona de silencio es de 4 módulos', () => {
    expect(ZONA_SILENCIO_MODULOS).toBe(4);
  });
});
