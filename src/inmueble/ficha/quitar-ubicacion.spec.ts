import { archivoDePrueba } from '../../../test/helpers/archivos.helper';
import {
  GPS_DE_PRUEBA,
  jpegConUbicacion,
  orientacionDe,
  pngConUbicacion,
  webpConUbicacion,
} from '../../../test/anuncio-fotos.datos';
import { quitarUbicacion } from './quitar-ubicacion';

const traeUbicacion = (archivo: Buffer) =>
  GPS_DE_PRUEBA.some((marca) => archivo.includes(marca));

const CON_UBICACION = {
  jpeg: jpegConUbicacion,
  png: pngConUbicacion,
  webp: webpConUbicacion,
};

describe('quitarUbicacion', () => {
  describe.each(Object.entries(CON_UBICACION))('%s', (_tipo, armar) => {
    it('quita la ubicación y deja la misma orientación', () => {
      for (const orientacion of [1, 3, 6, 8]) {
        const original = armar(orientacion);
        expect(traeUbicacion(original)).toBe(true);
        expect(orientacionDe(original)).toBe(orientacion);

        const limpio = quitarUbicacion(original);
        expect(limpio).not.toBeNull();
        expect(traeUbicacion(limpio!)).toBe(false);
        expect(orientacionDe(limpio!)).toBe(orientacion);
      }
    });

    it('limpiar dos veces es lo mismo que una, y no cambia el original', () => {
      const original = armar(6);
      const copia = Buffer.from(original);
      const limpio = quitarUbicacion(original)!;
      expect(quitarUbicacion(limpio)).toEqual(limpio);
      expect(original.equals(copia)).toBe(true);
    });

    it('un archivo cortado en cualquier punto no lanza, y si sale, sale sin ubicación', () => {
      const original = armar(6);
      for (let hasta = 0; hasta < original.length; hasta += 1) {
        const salida = quitarUbicacion(original.subarray(0, hasta));
        if (salida) expect(traeUbicacion(salida)).toBe(false);
      }
    });

    it('con cualquier byte dañado no lanza', () => {
      const original = armar(6);
      for (let i = 0; i < original.length; i += 1) {
        for (const valor of [0x00, 0xff, original[i] ^ 0x5a]) {
          const danado = Buffer.from(original);
          danado[i] = valor;
          expect(() => quitarUbicacion(danado)).not.toThrow();
        }
      }
    });
  });

  it('los datos de la imagen quedan byte por byte: no se vuelve a comprimir', () => {
    const { imagen, archivo } = jpegConUbicacion.partes(6);
    const limpio = quitarUbicacion(archivo)!;
    expect(limpio.includes(imagen)).toBe(true);
    expect(limpio.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
  });

  it('en un JPEG conserva el color (ICC y Adobe) y quita la segunda imagen de después del final', () => {
    const { archivo } = jpegConUbicacion.partes(1);
    const limpio = quitarUbicacion(archivo)!;
    expect(limpio.includes('ICC_PROFILE\0')).toBe(true);
    expect(limpio.includes('Adobe')).toBe(true);
    for (const fuera of ['MPF\0', 'Photoshop', 'http://ns.adobe', 'Exif']) {
      expect(limpio.includes(fuera)).toBe(false);
    }
    expect(limpio.indexOf(Buffer.from([0xff, 0xd9]))).toBe(limpio.length - 2);
  });

  it('un PNG sencillo queda igual, sin lo que traiga después del final', () => {
    const png = archivoDePrueba('png');
    expect(quitarUbicacion(archivoDePrueba('png', 'algo escondido'))).toEqual(
      png,
    );
  });

  it('un WebP sin la marca de EXIF ni XMP después de limpiarlo cuando no hay que girarlo', () => {
    const limpio = quitarUbicacion(webpConUbicacion(1))!;
    expect(limpio[20] & 0b1100).toBe(0);
    expect(limpio.readUInt32LE(4)).toBe(limpio.length - 8);
    expect(quitarUbicacion(webpConUbicacion(6))![20] & 0b1100).toBe(0b1000);
  });

  it.each([
    ['nada', Buffer.alloc(0)],
    ['un PDF', archivoDePrueba('pdf')],
    ['un video', archivoDePrueba('mp4')],
    ['texto', Buffer.from('hola')],
    ['un JPEG sin final', archivoDePrueba('jpeg')],
    ['un JPEG vacío', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
    ['un PNG sin final', archivoDePrueba('png').subarray(0, 40)],
  ])('%s: dice que no se pudo', (_que, archivo) => {
    expect(quitarUbicacion(archivo)).toBeNull();
  });
});
