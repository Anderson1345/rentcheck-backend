import { setTimeout as esperar } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { deflateSync } from 'node:zlib';
import {
  archivoDePrueba,
  EJECUTABLE_FALSO,
} from '../../test/helpers/archivos.helper';
import { textoVisibleDelPdf } from '../../test/helpers/texto-pdf.helper';
import { crearPdfConFotos, fotosEnDosColumnas } from './pdf-con-fotos';

const MB = 1024 * 1024;
const INFO = { titulo: 'Prueba', asunto: 'Prueba' };

/** Un PNG con transparencia, el que más cuesta: pdfkit lo descomprime y lo vuelve a comprimir. */
function pngConTransparencia(lado: number, danado = false): Buffer {
  const pedazo = (tipo: string, datos: Buffer) => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    return Buffer.concat([largo, Buffer.from(tipo), datos, Buffer.alloc(4)]);
  };
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(lado, 0);
  cabecera.writeUInt32BE(lado, 4);
  cabecera.set([8, 6, 0, 0, 0], 8);
  const pixeles = danado
    ? Buffer.from('esto no se puede descomprimir')
    : deflateSync(Buffer.alloc((lado * 4 + 1) * lado));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pedazo('IHDR', cabecera),
    pedazo('IDAT', pixeles),
    pedazo('IEND', Buffer.alloc(0)),
  ]);
}

const foto = (leer: (() => Promise<Buffer>) | null) => ({
  titulo: 'Cocina',
  detalle: 'Sin comentarios',
  leer,
});

async function leerTodo(pdf: AsyncIterable<Buffer>): Promise<Buffer> {
  const partes: Buffer[] = [];
  for await (const parte of pdf) partes.push(parte);
  return Buffer.concat(partes);
}

describe('PDF con fotos por flujo (BK2 G4)', () => {
  it('una foto que falta, que no baja o que está dañada lo dice, y las demás siguen', async () => {
    const pdf = crearPdfConFotos(INFO, (doc) =>
      fotosEnDosColumnas(doc, [
        foto(() => Promise.resolve(archivoDePrueba('jpeg'))),
        foto(null),
        foto(() => Promise.reject(new Error('no está'))),
        foto(() => Promise.resolve(EJECUTABLE_FALSO)),
        foto(() => Promise.resolve(pngConTransparencia(8, true))),
        foto(() => Promise.resolve(pngConTransparencia(8))),
      ]),
    );
    const buffer = await leerTodo(pdf);
    expect(buffer.subarray(-6).toString('latin1')).toContain('%%EOF');
    expect(
      textoVisibleDelPdf(buffer).split('no se pudo incluir').length - 1,
    ).toBe(4);
  });

  it('40 fotos pesadas no pasan de 150 MB de memoria adicional, aunque la red sea lenta', async () => {
    const png = pngConTransparencia(2000);
    // Se mide lo que está en uso, no lo que falta por recoger: eso depende de qué más corre en el computador.
    setFlagsFromString('--expose_gc');
    const recoger = runInNewContext('gc') as () => void;
    const memoria = () => {
      recoger();
      const { heapUsed, external } = process.memoryUsage();
      return heapUsed + external;
    };
    const antes = memoria();
    let maximo = 0;
    let bajadas = 0;
    let recibido = 0;
    const pdf = crearPdfConFotos(INFO, (doc) =>
      fotosEnDosColumnas(
        doc,
        Array.from({ length: 40 }, (_, i) =>
          foto(() => {
            bajadas += 1;
            maximo = Math.max(maximo, memoria());
            return Promise.resolve(
              i % 5 === 0
                ? png
                : Buffer.concat([
                    archivoDePrueba('jpeg'),
                    Buffer.alloc(8 * MB),
                  ]),
            );
          }),
        ),
      ),
    );
    for await (const parte of pdf as unknown as AsyncIterable<Buffer>) {
      recibido += parte.length;
      await esperar(1);
    }
    expect(bajadas).toBe(40);
    expect(recibido).toBeGreaterThan(32 * 8 * MB);
    const adicional = (maximo - antes) / MB;
    process.stdout.write(
      `PDF de 40 fotos: ${Math.round(recibido / MB)} MB enviados, ${Math.round(adicional)} MB de memoria adicional.\n`,
    );
    expect(adicional).toBeLessThan(150);
  }, 60_000);

  it('si quien lo pidió cierra la conexión, no se bajan más fotos', async () => {
    let bajadas = 0;
    const pdf = crearPdfConFotos(INFO, (doc) =>
      fotosEnDosColumnas(
        doc,
        Array.from({ length: 40 }, () =>
          foto(() => {
            bajadas += 1;
            return Promise.resolve(
              Buffer.concat([archivoDePrueba('jpeg'), Buffer.alloc(4 * MB)]),
            );
          }),
        ),
      ),
    ) as unknown as import('node:stream').Readable;
    await esperar(50);
    pdf.destroy();
    const alCerrar = bajadas;
    await esperar(100);
    expect(bajadas).toBe(alCerrar);
    expect(alCerrar).toBeLessThan(5);
  });
});
