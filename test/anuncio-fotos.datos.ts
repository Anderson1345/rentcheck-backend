import { crc32 } from 'node:zlib';
import { archivoDePrueba } from './helpers/archivos.helper';

// Fotos armadas a mano, con ubicación en todos los sitios donde un celular la suele dejar.

/** Una coordenada en rationals de Exif: 4° 42' 36" (Bogotá). Es lo que no puede quedar. */
const LATITUD = Buffer.alloc(24);
[4, 1, 42, 1, 3617, 100].forEach((n, i) => LATITUD.writeUInt32BE(n, i * 4));
const LUGAR = Buffer.from('4,42.6028N 74,4.3210W');

export const GPS_DE_PRUEBA = [LATITUD, LUGAR];

/** TIFF (lo de adentro de Exif) con la orientación, un IFD de GPS y una miniatura que trae otra vez la ubicación. */
function tiff(orientacion: number): Buffer {
  const entrada = (
    etiqueta: number,
    tipo: number,
    cuantos: number,
    valor: number,
  ) => {
    const e = Buffer.alloc(12);
    e.writeUInt16BE(etiqueta, 0);
    e.writeUInt16BE(tipo, 2);
    e.writeUInt32BE(cuantos, 4);
    if (tipo === 3) e.writeUInt16BE(valor, 8);
    else e.writeUInt32BE(valor, 8);
    return e;
  };
  const u16 = (n: number) => Buffer.from([n >> 8, n & 0xff]);
  const CERO = Buffer.alloc(4);
  // 8 (cabecera) + 2 + 2 × 12 + 4 = 38 es el IFD de GPS; 38 + 2 + 12 + 4 = 56 son los datos.
  return Buffer.concat([
    Buffer.from('MM\0*'),
    Buffer.from([0, 0, 0, 8]),
    u16(2),
    entrada(0x0112, 3, 1, orientacion),
    entrada(0x8825, 4, 1, 38),
    CERO,
    u16(1),
    entrada(0x0002, 5, 3, 56),
    CERO,
    LATITUD,
    Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
    LUGAR,
    Buffer.from([0xff, 0xd9]),
  ]);
}

const XMP = Buffer.concat([
  Buffer.from('<x:xmpmeta><rdf:Description exif:GPSLatitude="'),
  LUGAR,
  Buffer.from('"/></x:xmpmeta>'),
]);

const segmento = (marca: number, datos: Buffer) => {
  const cabecera = Buffer.from([0xff, marca, 0, 0]);
  cabecera.writeUInt16BE(datos.length + 2, 2);
  return Buffer.concat([cabecera, datos]);
};

function partesDeJpeg(orientacion: number) {
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), tiff(orientacion)]);
  const minimo = archivoDePrueba('jpeg');
  // Lo que sigue a SOI y JFIF (18 bytes) en el JPEG de siempre: tablas, cuadro y datos.
  const imagen = Buffer.concat([
    minimo.subarray(20),
    // Un 0xFF escapado y un reinicio, que son parte de los datos.
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
  ]);
  const archivo = Buffer.concat([
    minimo.subarray(0, 20),
    segmento(0xe1, exif),
    segmento(
      0xe1,
      Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0'), XMP]),
    ),
    segmento(0xe2, Buffer.concat([Buffer.from('MPF\0'), tiff(1)])),
    segmento(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01color')),
    segmento(0xed, Buffer.concat([Buffer.from('Photoshop 3.0\0'), LUGAR])),
    segmento(0xee, Buffer.from('Adobe\0\x64\0\0\0\0\x01')),
    segmento(0xfe, LUGAR),
    imagen,
    Buffer.from([0xff, 0xd9]),
    // La segunda imagen de un archivo MPF: después del final y con su propio Exif.
    Buffer.from([0xff, 0xd8]),
    segmento(0xe1, exif),
    Buffer.from([0xff, 0xd9]),
  ]);
  return { archivo, imagen };
}

export const jpegConUbicacion = Object.assign(
  (orientacion: number) => partesDeJpeg(orientacion).archivo,
  { partes: partesDeJpeg },
);

const trozoPng = (tipo: string, datos: Buffer) => {
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
};

export function pngConUbicacion(orientacion: number): Buffer {
  const png = archivoDePrueba('png');
  // Firma (8) e IHDR (25); lo demás son los datos y el final.
  return Buffer.concat([
    png.subarray(0, 33),
    trozoPng('eXIf', tiff(orientacion)),
    trozoPng('tEXt', Buffer.concat([Buffer.from('Comment\0'), LUGAR])),
    trozoPng(
      'iTXt',
      Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\0\0\0\0'), XMP]),
    ),
    png.subarray(33),
    LUGAR,
  ]);
}

const trozoRiff = (tipo: string, datos: Buffer) => {
  const largo = Buffer.alloc(4);
  largo.writeUInt32LE(datos.length);
  return Buffer.concat([
    Buffer.from(tipo, 'latin1'),
    largo,
    datos,
    Buffer.alloc(datos.length % 2),
  ]);
};

export function webpConUbicacion(orientacion: number): Buffer {
  const cuerpo = Buffer.concat([
    Buffer.from('WEBP'),
    trozoRiff('VP8X', Buffer.from([0b1100, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    trozoRiff('VP8L', Buffer.from([0x2f, 0, 0, 0, 0, 1, 2])),
    trozoRiff(
      'EXIF',
      Buffer.concat([Buffer.from('Exif\0\0'), tiff(orientacion)]),
    ),
    trozoRiff('XMP ', XMP),
  ]);
  const cabecera = Buffer.from('RIFF\0\0\0\0');
  cabecera.writeUInt32LE(cuerpo.length, 4);
  return Buffer.concat([cabecera, cuerpo, LUGAR]);
}

/** La orientación que leería un visor: la del primer Exif. Sin Exif, 1. Lee aparte del código que se prueba. */
export function orientacionDe(archivo: Buffer): number {
  const cabecera = archivo.indexOf(Buffer.from('MM\0*'));
  if (cabecera < 0) return 1;
  const ifd = cabecera + archivo.readUInt32BE(cabecera + 4);
  for (let i = 0; i < archivo.readUInt16BE(ifd); i += 1) {
    const entrada = ifd + 2 + i * 12;
    if (archivo.readUInt16BE(entrada) === 0x0112) {
      return archivo.readUInt16BE(entrada + 8);
    }
  }
  return 1;
}
