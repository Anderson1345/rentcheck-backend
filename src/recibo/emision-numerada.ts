import { Logger } from '@nestjs/common';
import { DocumentoEmitido, Prisma, TipoDocumentoEmitido } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  etiquetaDocumento,
  generarCodigoVerificacion,
  rutaDeDocumento,
  urlVerificacion,
} from './recibo.util';

/** Cuántas veces se reintenta el número si otra instancia lo toma primero. */
export const INTENTOS_DE_NUMERO = 12;

/** Lo que necesita el PDF de un documento numerado. */
export interface ContextoPdf {
  numero: number;
  etiqueta: string;
  codigo: string;
  emitidoEn: Date;
  urlVerificacion: string;
}

export interface OpcionesEmisionNumerada {
  prisma: PrismaService;
  almacenamiento: AlmacenamientoService;
  logger: Logger;
  arrendadorId: string;
  contratoId: string;
  tipo: TipoDocumentoEmitido;
  /** Lo que distingue a este documento: el pago (recibo) o la fecha de corte (paz y salvo). */
  vinculo: Pick<
    Prisma.DocumentoEmitidoUncheckedCreateInput,
    'pago_id' | 'acuerdo_id' | 'fecha_corte' | 'alcance' | 'contenido'
  >;
  /**
   * Relee el documento si otra petición ya lo creó (se llama en cada intento, dentro de la cola del
   * arrendador). null si todavía no existe.
   */
  existente: () => Promise<DocumentoEmitido | null>;
  /** Punto único de escritura de la fila (separado en cada servicio para poder probar fallos y carreras). */
  insertarFila: (
    datos: Prisma.DocumentoEmitidoUncheckedCreateInput,
  ) => Promise<{ count: number }>;
  construirPdf: (contexto: ContextoPdf) => Promise<Buffer>;
  /** Para el mensaje de error: "al pago X", "al contrato Y". */
  descripcion: string;
}

/**
 * Emite un documento con número consecutivo por (arrendador, tipo): `max+1`, PDF, huella SHA-256 del
 * buffer, subida con upsert=false FUERA de toda transacción y fila con `createMany({ skipDuplicates })`.
 * - Si falla la subida, no hay fila y no se consumió número.
 * - Si falla la fila, se borra el archivo huérfano y no se consumió número.
 * - Con `count = 0`: o el documento ya existía (se devuelve, `creado: false`) o otra instancia tomó el
 *   número (se reintenta con el siguiente, hasta INTENTOS_DE_NUMERO veces).
 * Debe llamarse dentro de la cola del arrendador para no repetir trabajo en esta instancia.
 */
export async function emitirNumerado(
  op: OpcionesEmisionNumerada,
): Promise<{ documento: DocumentoEmitido; creado: boolean }> {
  let numeroMinimo = 1;
  for (let intento = 1; intento <= INTENTOS_DE_NUMERO; intento += 1) {
    const yaCreado = await op.existente();
    if (yaCreado) {
      return { documento: yaCreado, creado: false };
    }
    const ultimo = await op.prisma.documentoEmitido.aggregate({
      where: { arrendador_id: op.arrendadorId, tipo: op.tipo },
      _max: { numero: true },
    });
    const numero = Math.max((ultimo._max.numero ?? 0) + 1, numeroMinimo);
    const codigo = generarCodigoVerificacion();
    const emitidoEn = new Date();

    const buffer = await op.construirPdf({
      numero,
      etiqueta: etiquetaDocumento(op.tipo, numero),
      codigo,
      emitidoEn,
      urlVerificacion: urlVerificacion(codigo, op.tipo),
    });
    const hash = createHash('sha256').update(buffer).digest('hex');
    const ruta = rutaDeDocumento(op.arrendadorId, op.tipo, numero, hash);

    // Si la subida falla, no hay fila y no se consumió ningún número.
    await op.almacenamiento.subirArchivo(
      buffer,
      ruta,
      'application/pdf',
      false,
    );

    let creadas: number;
    try {
      ({ count: creadas } = await op.insertarFila({
        id: randomUUID(),
        arrendador_id: op.arrendadorId,
        contrato_id: op.contratoId,
        tipo: op.tipo,
        numero,
        codigo_verificacion: codigo,
        ruta,
        hash_sha256: hash,
        emitido_en: emitidoEn,
        pago_id: null,
        fecha_corte: null,
        ...op.vinculo,
      }));
    } catch (error) {
      await eliminarArchivoHuerfano(op, ruta);
      throw error;
    }

    if (creadas === 1) {
      const documento = await op.prisma.documentoEmitido.findUniqueOrThrow({
        where: { codigo_verificacion: codigo },
      });
      return { documento, creado: true };
    }

    // count = 0: o el documento ya existe (otra petición lo creó) o otra instancia tomó este número.
    await eliminarArchivoHuerfano(op, ruta);
    const creadoPorOtra = await op.existente();
    if (creadoPorOtra) {
      return { documento: creadoPorOtra, creado: false };
    }
    numeroMinimo = numero + 1;
  }
  throw new Error(`No fue posible asignar un número ${op.descripcion}.`);
}

async function eliminarArchivoHuerfano(
  op: OpcionesEmisionNumerada,
  ruta: string,
): Promise<void> {
  try {
    await op.almacenamiento.eliminarArchivo(ruta);
  } catch {
    op.logger.warn('No se pudo eliminar un archivo huérfano de documento.');
  }
}
