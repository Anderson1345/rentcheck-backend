import {
  EstadoReporteAnuncio,
  MotivoReporteAnuncio,
  type Prisma,
  TipoAlerta,
} from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import {
  type ClienteDeTransaccion,
  registrarHecho,
  SISTEMA,
} from '../hecho/registrar-hecho';

export const MOTIVOS_GRAVES: readonly MotivoReporteAnuncio[] = [
  MotivoReporteAnuncio.PIDE_PLATA_ANTES,
  MotivoReporteAnuncio.NO_EXISTE,
];
const GRAVES_PARA_OCULTAR = 3;
/** Con tantos reportes descartados, los de esa cuenta se reciben y se revisan, pero no ocultan. */
const DESCARTADOS_PARA_NO_CONTAR = 3;

/** Lo que hay que leer de quien reportó para saber si cuenta. */
export const SELECT_QUIEN_REPORTO = {
  correo_verificado_en: true,
  baja_en: true,
  _count: {
    select: {
      reportes_anuncio: { where: { estado: EstadoReporteAnuncio.DESCARTADO } },
    },
  },
} as const satisfies Prisma.InquilinoSelect;
type QuienReporto = Prisma.InquilinoGetPayload<{
  select: typeof SELECT_QUIEN_REPORTO;
}>;

/** Correo comprobado, cuenta abierta y menos de tres reportes descartados. */
export const cuentaParaOcultar = (quien: QuienReporto): boolean =>
  quien.correo_verificado_en !== null &&
  quien.baja_en === null &&
  quien._count.reportes_anuncio < DESCARTADOS_PARA_NO_CONTAR;

/**
 * Oculta el anuncio si ya tiene tres reportes graves que cuentan (BK3 H3). Son de cuentas distintas porque hay uno por
 * persona y anuncio. Quien llama tiene la fila del anuncio bloqueada: con varios reportes a la vez, uno solo lo oculta.
 */
export async function ocultarSiHaceFalta(
  tx: ClienteDeTransaccion,
  anuncioId: string,
): Promise<void> {
  const graves = await tx.reporteAnuncio.findMany({
    where: {
      anuncio_id: anuncioId,
      estado: EstadoReporteAnuncio.POR_REVISAR,
      motivo: { in: [...MOTIVOS_GRAVES] },
    },
    select: { inquilino: { select: SELECT_QUIEN_REPORTO } },
  });
  const cuentan = graves.filter(({ inquilino }) =>
    cuentaParaOcultar(inquilino),
  );
  if (cuentan.length < GRAVES_PARA_OCULTAR) return;
  const { count } = await tx.anuncio.updateMany({
    where: { id: anuncioId, oculto_en: null, cerrado_en: null },
    // Cada revisión se explica una vez: lo que se dijo en una anterior ya se tuvo en cuenta.
    data: { oculto_en: new Date(), explicacion: null, explicado_en: null },
  });
  if (count === 0) return;
  const { arrendador_id, unidad } = await tx.anuncio.findUniqueOrThrow({
    where: { id: anuncioId },
    select: { arrendador_id: true, unidad: { select: { nombre: true } } },
  });
  await registrarHecho(tx, {
    tipo: 'ANUNCIO_OCULTO',
    contrato_id: null,
    arrendador_id,
    unidad_id: null,
    quien: SISTEMA,
    antes: null,
    despues: { anuncio: anuncioId },
  });
  await crearAlerta(tx, {
    arrendador_id,
    anuncio_id: anuncioId,
    tipo: TipoAlerta.ANUNCIO_EN_REVISION,
    mensaje: `Tu anuncio de «${unidad.nombre}» no se ve por ahora: recibimos reportes y lo vamos a revisar. Puedes contar tu versión una vez.`,
  });
}
