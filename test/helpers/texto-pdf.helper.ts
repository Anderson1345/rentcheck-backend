import { inflateSync } from 'zlib';

/** Contenido descomprimido de cada flujo del PDF (los que no se pueden descomprimir se omiten). */
function flujosDelPdf(pdf: Buffer): string[] {
  const crudo = pdf.toString('latin1');
  // Solo se quita el salto de línea: un `\r` antes de él puede ser el último byte comprimido (1 de cada 256).
  const flujos = /stream\r?\n([\s\S]*?)\nendstream/g;
  const contenidos: string[] = [];
  let flujo: RegExpExecArray | null;
  while ((flujo = flujos.exec(crudo)) !== null) {
    try {
      contenidos.push(
        inflateSync(Buffer.from(flujo[1], 'latin1')).toString('latin1'),
      );
    } catch {
      continue;
    }
  }
  return contenidos;
}

/**
 * Texto de un PDF generado con pdfkit y fuentes estándar: descomprime los flujos de contenido y decodifica
 * las cadenas hexadecimales de cada operador de texto (Latin-1), uniendo los pedazos que pdfkit separa por
 * el ajuste de pares de letras (kerning). Cada línea del documento queda separada por un espacio, y el
 * espacio en blanco se normaliza. Incluye también el texto literal del diccionario de información.
 */
export function textoDelPdf(pdf: Buffer): string {
  return textoDecodificado(pdf, [pdf.toString('latin1')]);
}

/**
 * Solo lo que el documento muestra (el texto de sus páginas), sin los bytes crudos del archivo: sirve para
 * afirmar que algo NO aparece sin que una coincidencia casual dentro de los datos comprimidos lo falsee.
 */
export function textoVisibleDelPdf(pdf: Buffer): string {
  return textoDecodificado(pdf, []);
}

function textoDecodificado(pdf: Buffer, partes: string[]): string {
  for (const contenido of flujosDelPdf(pdf)) {
    const arreglos = /\[([^\]]*)\]\s*TJ/g;
    let arreglo: RegExpExecArray | null;
    while ((arreglo = arreglos.exec(contenido)) !== null) {
      const cadenas = [...arreglo[1].matchAll(/<([0-9a-fA-F]*)>/g)].map((m) =>
        Buffer.from(m[1], 'hex').toString('latin1'),
      );
      partes.push(cadenas.join(''));
    }
  }
  return partes.join('\n').replace(/\s+/g, ' ');
}

/** Cantidad de rectángulos ("re") dibujados en el PDF: los módulos oscuros del QR más su fondo. */
export function cantidadDeRectangulos(pdf: Buffer): number {
  return flujosDelPdf(pdf).reduce(
    (total, contenido) => total + (contenido.match(/ re\b/g) ?? []).length,
    0,
  );
}
