import type { AppDePrueba } from './helpers/app-de-prueba';
import {
  crearInmueble,
  type RespuestaCrearContrato,
} from './helpers/crear-datos.helper';
import type { Escenario } from './helpers/escenario';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

export type Json = Record<string, unknown>;
export const cuerpo = <T = Json>(r: { body: unknown }) => r.body as T;

let n = 0;
/** Sirve para cualquier tipo que lleve solo números. */
export const numeroNuevo = () => String(70_500_000 + (n += 1));

export const persona = (cedula?: string, tipo_documento?: string) => ({
  nombre: 'Fermin Zubizarreta',
  telefono: '3114567890',
  ...(cedula === undefined ? {} : { cedula }),
  ...(tipo_documento === undefined ? {} : { tipo_documento }),
});

export const conDocumento = (
  e: Escenario,
  cedula: string,
  tipo?: string,
  datos: Json = {},
) => e.contrato({ inquilino_nuevo: persona(cedula, tipo), ...datos });

/** Una unidad libre, para pedir varios contratos a la vez. */
export const unidadLibre = async (e: Escenario) =>
  (await crearInmueble(e.app, e.token, `DOC-${(n += 1)}`)).unidades[0].id;

export const codigoDe = (c: RespuestaCrearContrato) => c.codigo_acceso!.codigo;

/** El PDF del contrato va justificado y su texto sale sin algunos espacios: se compara sin ninguno. */
export const pegado = (texto: string) => texto.replace(/\s/g, '');

/** Lo que dicen todos los documentos de un contrato, del más viejo al más nuevo, sin espacios. */
export async function papeles(
  { prisma, bucket }: AppDePrueba,
  contratoId: string,
) {
  const documentos = await prisma.documentoContrato.findMany({
    where: { contrato_id: contratoId },
    orderBy: { version: 'asc' },
  });
  return documentos.map(({ tipo, ruta, hash_sha256 }) => ({
    tipo,
    hash: hash_sha256,
    texto: pegado(textoVisibleDelPdf(bucket.archivos.get(ruta)!)),
  }));
}
