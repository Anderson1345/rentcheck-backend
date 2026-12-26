/**
 * Quita de una foto los datos de ubicación (BK3 H2) sin volver a comprimirla: copia lo que hace falta para verla y deja
 * por fuera todo lo demás (Exif con su miniatura, XMP, IPTC, comentarios y lo que venga después del final). Es una lista
 * de lo que se queda, no de lo que se va: un dato de un tipo nuevo tampoco pasa. De Exif solo vuelve la orientación.
 *
 * Devuelve null si el archivo está roto o no se reconoce: nunca lanza. Función pura; no cambia el original.
 */
export function quitarUbicacion(archivo: Buffer): Buffer | null {
  try {
    if (archivo.subarray(0, 2).equals(SOI)) return limpiarJpeg(archivo);
    if (archivo.subarray(0, 8).equals(FIRMA_PNG)) return limpiarPng(archivo);
    if (archivo.subarray(0, 4).toString('latin1') === 'RIFF') {
      return limpiarWebp(archivo);
    }
    return null;
  } catch {
    // Un largo que se sale del archivo: Buffer lanza RangeError al leer.
    return null;
  }
}

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXIF = Buffer.from('Exif\0\0', 'latin1');
const ETIQUETA_ORIENTACION = 0x0112;

/** Un pedazo exacto del archivo; `subarray` a secas recorta en silencio si no alcanza. */
function tramo(archivo: Buffer, desde: number, largo: number): Buffer {
  if (desde + largo > archivo.length) throw new RangeError('Archivo cortado');
  return archivo.subarray(desde, desde + largo);
}

const empieza = (datos: Buffer, con: string | Buffer) => {
  const inicio = typeof con === 'string' ? Buffer.from(con, 'latin1') : con;
  return datos.subarray(0, inicio.length).equals(inicio);
};

/** De 1 a 8; null si no está o el bloque no se entiende (un visor tampoco lo entendería). */
function leerOrientacion(tiff: Buffer): number | null {
  try {
    const intel = empieza(tiff, 'II*\0');
    if (!intel && !empieza(tiff, 'MM\0*')) return null;
    const u16 = (en: number) =>
      intel ? tiff.readUInt16LE(en) : tiff.readUInt16BE(en);
    const ifd = intel ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    const entradas = u16(ifd);
    for (let i = 0; i < entradas; i += 1) {
      const entrada = ifd + 2 + i * 12;
      if (u16(entrada) === ETIQUETA_ORIENTACION) {
        const valor = u16(entrada + 8);
        return valor >= 1 && valor <= 8 ? valor : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** Un TIFF con una sola entrada: la orientación. null si la foto ya está derecha. */
function soloOrientacion(orientacion: number | null): Buffer | null {
  if (orientacion === null || orientacion === 1) return null;
  const tiff = Buffer.alloc(26);
  tiff.write('MM\0*', 0, 'latin1');
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(ETIQUETA_ORIENTACION, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientacion, 18);
  return tiff;
}

const sinCabeceraExif = (datos: Buffer) =>
  empieza(datos, EXIF) ? datos.subarray(EXIF.length) : datos;

// ---- JPEG ----

/** Tablas, cuadros y lo demás que hace falta para decodificar. */
const esDeLaImagen = (marca: number) =>
  (marca >= 0xc0 && marca <= 0xcf) || (marca >= 0xda && marca <= 0xdf);
const esCuadro = (marca: number) =>
  marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca);
const SOS = 0xda;

function limpiarJpeg(archivo: Buffer): Buffer | null {
  const cabecera: Buffer[] = [];
  const imagen: Buffer[] = [];
  let orientacion: number | null = null;
  let hayCuadro = false;
  let hayDatos = false;
  let i = 2;
  for (;;) {
    if (archivo.readUInt8(i) !== 0xff) return null;
    while (archivo.readUInt8(i + 1) === 0xff) i += 1;
    const marca = archivo.readUInt8(i + 1);
    if (marca === 0xd9) break;
    const largo = archivo.readUInt16BE(i + 2);
    if (largo < 2) return null;
    const datos = tramo(archivo, i + 4, largo - 2);
    const completo = tramo(archivo, i, largo + 2);
    i += largo + 2;

    if (esDeLaImagen(marca)) {
      imagen.push(completo);
      hayCuadro ||= esCuadro(marca);
      if (marca === SOS) {
        const fin = finDeLosDatos(archivo, i);
        imagen.push(archivo.subarray(i, fin));
        i = fin;
        hayDatos = true;
      }
    } else if (marca === 0xe0 && empieza(datos, 'JFIF\0')) {
      // Sin la miniatura que puede llevar pegada.
      const jfif = Buffer.from(tramo(datos, 0, 14));
      jfif.writeUInt16BE(0, 12);
      cabecera.unshift(segmento(marca, jfif));
    } else if (marca === 0xe1 && empieza(datos, EXIF)) {
      orientacion ??= leerOrientacion(datos.subarray(EXIF.length));
    } else if (
      // El color: el perfil ICC, y la marca de Adobe que dice cómo están guardados los canales.
      (marca === 0xe2 && empieza(datos, 'ICC_PROFILE\0')) ||
      (marca === 0xee && empieza(datos, 'Adobe') && datos.length === 12)
    ) {
      cabecera.push(completo);
    } else if (!(marca >= 0xe0 && marca <= 0xef) && marca !== 0xfe) {
      return null;
    }
  }
  if (!hayCuadro || !hayDatos) return null;
  const tiff = soloOrientacion(orientacion);
  if (tiff) {
    const jfif = cabecera[0]?.[1] === 0xe0 ? 1 : 0;
    cabecera.splice(jfif, 0, segmento(0xe1, Buffer.concat([EXIF, tiff])));
  }
  return Buffer.concat([SOI, ...cabecera, ...imagen, EOI]);
}

function segmento(marca: number, datos: Buffer): Buffer {
  const cabecera = Buffer.from([0xff, marca, 0, 0]);
  cabecera.writeUInt16BE(datos.length + 2, 2);
  return Buffer.concat([cabecera, datos]);
}

/** Dónde está la marca que sigue a los datos comprimidos: ni un 0xFF escapado ni un reinicio lo son. */
function finDeLosDatos(archivo: Buffer, desde: number): number {
  for (let i = desde; ; i += 1) {
    i = archivo.indexOf(0xff, i);
    if (i < 0) throw new RangeError('Archivo cortado');
    const sigue = archivo.readUInt8(i + 1);
    const esReinicio = sigue >= 0xd0 && sigue <= 0xd7;
    if (sigue !== 0x00 && sigue !== 0xff && !esReinicio) return i;
  }
}

// ---- PNG ----

const TROZOS_PNG = new Set([
  ...['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sRGB'],
  ...['sBIT', 'bKGD', 'hIST', 'pHYs', 'sPLT', 'cICP', 'mDCV', 'cLLI'],
  ...['acTL', 'fcTL', 'fdAT'],
]);

function limpiarPng(archivo: Buffer): Buffer | null {
  const trozos: Buffer[] = [];
  let orientacion: number | null = null;
  let hayDatos = false;
  let i = 8;
  for (;;) {
    const largo = archivo.readUInt32BE(i);
    const tipo = tramo(archivo, i + 4, 4).toString('latin1');
    const completo = tramo(archivo, i, largo + 12);
    if (trozos.length === 0 && tipo !== 'IHDR') return null;
    if (TROZOS_PNG.has(tipo)) {
      trozos.push(completo);
      hayDatos ||= tipo === 'IDAT';
    } else if (tipo === 'eXIf') {
      const tiff = tramo(archivo, i + 8, largo);
      orientacion ??= leerOrientacion(sinCabeceraExif(tiff));
    } else if (/^[A-Z]/.test(tipo)) {
      // En mayúscula es obligatorio para verlo, y no se conoce.
      return null;
    }
    i += largo + 12;
    if (tipo === 'IEND') break;
  }
  if (!hayDatos) return null;
  const tiff = soloOrientacion(orientacion);
  if (tiff) trozos.splice(1, 0, trozoPng('eXIf', tiff));
  return Buffer.concat([FIRMA_PNG, ...trozos]);
}

function trozoPng(tipo: string, datos: Buffer): Buffer {
  const trozo = Buffer.alloc(datos.length + 12);
  trozo.writeUInt32BE(datos.length, 0);
  trozo.write(tipo, 4, 'latin1');
  datos.copy(trozo, 8);
  trozo.writeUInt32BE(crc32(trozo.subarray(4, -4)), datos.length + 8);
  return trozo;
}

/** El de PNG. `zlib.crc32` no está en todas las versiones de Node 20. */
function crc32(datos: Buffer): number {
  let crc = ~0;
  for (const byte of datos) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ~crc >>> 0;
}

// ---- WebP ----

const TROZOS_WEBP = new Set([
  ...['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP'],
]);
const CON_EXIF = 0b1000;
const CON_XMP = 0b0100;

function limpiarWebp(archivo: Buffer): Buffer | null {
  const cuerpo = tramo(archivo, 8, archivo.readUInt32LE(4));
  if (!empieza(cuerpo, 'WEBP')) return null;
  const trozos: Buffer[] = [];
  let extendido: Buffer | null = null;
  let orientacion: number | null = null;
  let hayDatos = false;
  for (let i = 4; i < cuerpo.length;) {
    const tipo = tramo(cuerpo, i, 4).toString('latin1');
    const largo = cuerpo.readUInt32LE(i + 4);
    const datos = tramo(cuerpo, i + 8, largo);
    // Los de largo impar llevan un byte de relleno.
    i += 8 + largo + (largo % 2);
    if (TROZOS_WEBP.has(tipo)) {
      const trozo = trozoRiff(tipo, datos);
      if (tipo === 'VP8X') extendido ??= trozo;
      hayDatos ||= ['VP8 ', 'VP8L', 'ANMF'].includes(tipo);
      trozos.push(trozo);
    } else if (tipo === 'EXIF') {
      orientacion ??= leerOrientacion(sinCabeceraExif(datos));
    }
  }
  if (!hayDatos) return null;
  if (extendido) {
    const tiff = soloOrientacion(orientacion);
    const marcas = extendido.readUInt8(8) & ~(CON_EXIF | CON_XMP);
    extendido.writeUInt8(tiff ? marcas | CON_EXIF : marcas, 8);
    if (tiff) trozos.push(trozoRiff('EXIF', tiff));
  }
  const limpio = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), ...trozos]);
  limpio.writeUInt32LE(limpio.length - 8, 4);
  return limpio;
}

function trozoRiff(tipo: string, datos: Buffer): Buffer {
  const trozo = Buffer.alloc(8 + datos.length + (datos.length % 2));
  trozo.write(tipo, 0, 'latin1');
  trozo.writeUInt32LE(datos.length, 4);
  datos.copy(trozo, 8);
  return trozo;
}
