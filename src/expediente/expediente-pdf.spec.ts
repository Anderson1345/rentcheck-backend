import { Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { archivoDePrueba } from '../../test/helpers/archivos.helper';
import { textoVisibleDelPdf } from '../../test/helpers/texto-pdf.helper';
import {
  type DatosDelExpediente,
  LO_QUE_ES_EL_EXPEDIENTE,
  NADA_GUARDADO,
  paginasAproximadas,
  pdfDelExpediente,
} from './expediente-pdf';
import { celda, zipDelExpediente } from './expediente-zip';
import type { Cosa, SeccionLeida } from './leer-expediente';
import { SECCIONES_EXPEDIENTE, TITULO_DE_SECCION } from './secciones';

const MB = 1024 * 1024;
const dia = (mes: number, d = 1) => new Date(Date.UTC(2031, mes, d));

const datosDe = (
  llenas: Partial<Record<string, Partial<SeccionLeida>>> = {},
): DatosDelExpediente => ({
  unidad: 'Apto 301',
  direccion: 'Calle 1 # 2-3',
  arrendador_nombre: 'Rosalba Quintanilla',
  inquilino_nombre: 'Fermin Zubizarreta',
  lo_pidio: 'Quien vive ahí',
  hecho_en: dia(24),
  rango: { desde: null, hasta: null },
  secciones: SECCIONES_EXPEDIENTE.map((seccion) => ({
    seccion,
    intro: [],
    cosas: [],
    archivos: [],
    ...llenas[seccion],
  })),
});

/** 24 meses: cada uno con su pago reportado, aprobado y con recibo, dos servicios y un aviso. */
function dosAnos(): DatosDelExpediente {
  const meses = Array.from({ length: 24 }, (_, i) => i);
  const cosas = (textos: string[]): Cosa[] =>
    meses.flatMap((m) =>
      textos.map((texto, i) => ({
        dia: dia(m, 5 + i),
        texto,
        nota: 'Huella: ' + 'a'.repeat(64),
      })),
    );
  const fotos = Array.from({ length: 60 }, (_, i) => ({
    titulo: `Zona ${i + 1}`,
    detalle: 'Quien arrienda, 1 de enero de 2031',
    ruta: `foto-${i}.jpg`,
  }));
  return datosDe({
    PAGOS: {
      cosas: cosas([
        'Se reportó un pago de $1.000.000.',
        'Se aprobó el pago de $1.000.000.',
        'Documento guardado: Recibo R-000001.',
      ]),
      archivos: meses.map((m) => ({
        ruta: `comprobante-${m}.jpg`,
        que: 'Comprobante',
        dia: dia(m),
        huella: null,
      })),
    },
    SERVICIOS: { cosas: cosas(['Se subió el agua.', 'Se subió la luz.']) },
    AVISOS_COBRO: { cosas: cosas(['Quien arrienda abrió el mensaje.']) },
    ENTREGA: {
      cosas: [{ dia: dia(0), texto: 'Fotos de la entrega', fotos }],
      archivos: fotos.map((f) => ({
        ruta: f.ruta,
        que: f.titulo,
        dia: dia(0),
        huella: null,
      })),
    },
  });
}

async function leerTodo(flujo: AsyncIterable<Buffer>): Promise<Buffer> {
  const partes: Buffer[] = [];
  for await (const parte of flujo) partes.push(parte);
  return Buffer.concat(partes);
}

describe('Expediente (BK2 G6)', () => {
  it('dice qué es, trae el índice con la página de cada sección y nada queda en blanco', async () => {
    const datos = dosAnos();
    const pdf = await leerTodo(
      pdfDelExpediente(datos, () => Promise.resolve(archivoDePrueba('jpeg'))),
    );
    const texto = textoVisibleDelPdf(pdf);
    expect(texto).toContain(LO_QUE_ES_EL_EXPEDIENTE);
    expect(texto.split(NADA_GUARDADO)).toHaveLength(1 + 5);
    // La página que dice el índice es donde de verdad empieza la sección.
    const paginas = texto.split(/Página \d+ de \d+/).slice(0, -1);
    for (const { seccion } of datos.secciones) {
      const titulo = TITULO_DE_SECCION[seccion];
      const enIndice = new RegExp(`${titulo}: [^:]*?página (\\d+)`).exec(
        paginas[0],
      );
      expect(paginas[Number(enIndice?.[1]) - 1]).toContain(titulo);
    }
    const aproximadas = paginasAproximadas(datos.secciones);
    expect(aproximadas).toBeGreaterThan(paginas.length * 0.6);
    expect(aproximadas).toBeLessThan(paginas.length * 1.6);
  });

  it('una celda del índice nunca es una fórmula ni rompe la fila', () => {
    expect(celda('=1+1')).toBe(`"'=1+1"`);
    expect(celda('@x')).toBe(`"'@x"`);
    expect(celda('di "hola";\r\nya')).toBe('"di ""hola""; ya"');
  });

  it.each(['PDF', 'ZIP'] as const)(
    '24 meses y 60 fotos en %s no pasan de 200 MB de memoria adicional, aunque la red sea lenta',
    async (formato) => {
      setFlagsFromString('--expose_gc');
      const recoger = runInNewContext('gc') as () => void;
      const enUso = () => {
        const { heapUsed, external } = process.memoryUsage();
        return heapUsed + external;
      };
      recoger();
      const antes = enUso();
      // Como una foto de verdad: no se comprime.
      const relleno = randomBytes(6 * MB);
      let maximo = 0;
      let enUsoMaximo = 0;
      let bajadas = 0;
      const descargar = () => {
        bajadas += 1;
        maximo = Math.max(maximo, enUso());
        if (bajadas % 5 === 0) {
          recoger();
          enUsoMaximo = Math.max(enUsoMaximo, enUso());
        }
        return Promise.resolve(
          Buffer.concat([archivoDePrueba('jpeg'), relleno]),
        );
      };
      const datos = dosAnos();
      const flujo =
        formato === 'PDF'
          ? pdfDelExpediente(datos, descargar)
          : zipDelExpediente(datos, descargar, new Logger());
      let recibido = 0;
      for await (const parte of flujo as unknown as AsyncIterable<Buffer>) {
        // Una pausa por cada MB: quien lo recibe es más lento que el servidor.
        const pausa =
          Math.floor((recibido + parte.length) / MB) > recibido / MB;
        recibido += parte.length;
        maximo = Math.max(maximo, enUso());
        if (pausa) await esperar(1);
      }
      expect(bajadas).toBe(formato === 'PDF' ? 60 : 60 + 60 + 24);
      const extra = (n: number) => Math.round((n - antes) / MB);
      process.stdout.write(
        `Expediente en ${formato}, 24 meses y 60 fotos de 6 MB: ${Math.round(recibido / MB)} MB enviados; memoria adicional ${extra(maximo)} MB en el peor momento, ${extra(enUsoMaximo)} MB en uso.\n`,
      );
      expect(extra(enUsoMaximo)).toBeLessThan(200);
    },
    120_000,
  );

  it('si quien lo pidió cierra la conexión, no se baja nada más', async () => {
    let bajadas = 0;
    const zip = zipDelExpediente(
      dosAnos(),
      () => {
        bajadas += 1;
        return Promise.resolve(
          Buffer.concat([archivoDePrueba('jpeg'), Buffer.alloc(6 * MB, 7)]),
        );
      },
      { warn: () => undefined, error: () => undefined } as unknown as Logger,
    );
    for await (const parte of zip as unknown as AsyncIterable<Buffer>) {
      if (parte.length > 0 && bajadas > 1) break;
    }
    await esperar(200);
    const alCerrar = bajadas;
    await esperar(300);
    expect(bajadas).toBe(alCerrar);
    expect(alCerrar).toBeLessThan(10);
  });
});
