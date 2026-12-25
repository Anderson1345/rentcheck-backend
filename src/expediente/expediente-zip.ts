import { createHash } from 'node:crypto';
import type { Logger } from '@nestjs/common';
import type { PassThrough } from 'node:stream';
import { extensionDeRuta } from '../common/extension-de-ruta.util';
import { crearZipPorFlujo } from '../common/zip-por-flujo';
import { type DatosDelExpediente, pdfDelExpediente } from './expediente-pdf';
import { TITULO_DE_SECCION } from './secciones';

const CARPETA = {
  CONTRATO: 'contrato',
  PAGOS: 'pagos',
  AVISOS_COBRO: 'avisos-de-cobro',
  SERVICIOS: 'servicios',
  ARREGLOS: 'arreglos',
  ENTREGA: 'entrega',
  DESACUERDOS: 'desacuerdos',
  ACUERDOS: 'acuerdos-de-pago',
  SOPORTES: 'soportes',
} as const;

const ENCABEZADO = [
  'archivo',
  'seccion',
  'que_es',
  'fecha',
  'huella_sha256',
  'nota',
];

/**
 * Una celda. Va entre comillas y, si empieza por algo que una hoja de cálculo tomaría como fórmula, con un apóstrofo
 * antes: los títulos los escriben personas.
 */
export function celda(texto: string): string {
  const segura = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
  return `"${segura.replace(/"/g, '""').replace(/\s+/g, ' ')}"`;
}

/** El PDF, los archivos originales y un índice con la huella de cada uno, calculada sobre lo que de verdad va en el ZIP. */
export function zipDelExpediente(
  datos: DatosDelExpediente,
  descargar: (ruta: string) => Promise<Buffer>,
  logger: Logger,
): PassThrough {
  return crearZipPorFlujo(
    logger,
    'El ZIP de un expediente',
    async ({ agregar, cancelado }) => {
      const filas = [ENCABEZADO];
      await agregar('expediente.pdf', pdfDelExpediente(datos, descargar));
      for (const { seccion, archivos } of datos.secciones) {
        for (const [i, archivo] of archivos.entries()) {
          if (cancelado()) return;
          const fecha = archivo.dia.toISOString().slice(0, 10);
          const nombre = `${CARPETA[seccion]}/${String(i + 1).padStart(3, '0')}-${fecha}${extensionDeRuta(archivo.ruta) ?? ''}`;
          const fila = (huella: string, nota: string) =>
            filas.push([
              nombre,
              TITULO_DE_SECCION[seccion],
              archivo.que,
              fecha,
              huella,
              nota,
            ]);
          const contenido = await descargar(archivo.ruta).catch(() => null);
          if (!contenido) {
            fila('', 'No estaba disponible al hacer este ZIP. No va incluido.');
            continue;
          }
          const huella = createHash('sha256').update(contenido).digest('hex');
          fila(
            huella,
            archivo.huella === null
              ? ''
              : archivo.huella === huella
                ? 'Igual a la huella que se guardó al crearlo.'
                : 'Distinta de la huella que se guardó al crearlo.',
          );
          await agregar(nombre, contenido);
        }
      }
      // Con la marca de orden de bytes y punto y coma, una hoja de cálculo en español lo abre bien.
      await agregar(
        'INDICE.csv',
        Buffer.from(
          `\ufeff${filas.map((f) => f.map(celda).join(';')).join('\r\n')}\r\n`,
          'utf8',
        ),
      );
    },
  );
}
