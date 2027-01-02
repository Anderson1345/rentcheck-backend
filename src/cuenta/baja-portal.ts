import {
  EstadoContrato,
  EstadoConversacion,
  EstadoVisita,
  MotivoCierreAnuncio,
  MotivoCierreConversacion,
  type Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { cerrarAnuncio } from '../anuncio/cerrar-anuncio';
import {
  deArrendador,
  deInquilino,
  type QuienMira,
} from '../common/quien-mira';
import { bloquearUnidad } from '../contrato/reglas-contrato';
import { avisarSiempre } from '../conversacion/avisar';
import {
  deQuien,
  laOtraParte,
  tomarConversacion,
} from '../conversacion/conversacion-propia';
import {
  cerrarVisita,
  VISITAS_EN_PIE,
} from '../conversacion/visita/cerrar-visita';
import {
  elArrendador,
  quienEs,
  registrarHecho,
} from '../hecho/registrar-hecho';
import type { PrismaService } from '../prisma/prisma.service';
import { losQuePuso } from '../reporte/bloqueos-propios';

// Lo que hace la baja con el portal (BK3 H8). Qué queda y qué no, por tabla: `tablas-de-la-persona.ts`.

const enPie = (quien: QuienMira): Prisma.ConversacionWhereInput => ({
  ...deQuien(quien),
  OR: [
    { estado: EstadoConversacion.ABIERTA },
    { visitas: { some: { estado: { in: [...VISITAS_EN_PIE] } } } },
  ],
});

const idsEnPie = async (
  db: Pick<Prisma.TransactionClient, 'conversacion'>,
  quien: QuienMira,
): Promise<string[]> =>
  (
    await db.conversacion.findMany({
      where: enPie(quien),
      orderBy: { id: 'asc' },
      select: { id: true },
    })
  ).map(({ id }) => id);

/** Cierra una, con su visita, y le avisa a la otra persona. La cuenta todavía tiene que estar abierta. */
async function cerrarPorBaja(
  tx: Prisma.TransactionClient,
  id: string,
  quien: QuienMira,
): Promise<void> {
  const conversacion = await tomarConversacion(tx, id, quien);
  const ahora = new Date();
  const motivo = MotivoCierreConversacion.CUENTA_CERRADA;
  const { count: cerradas } = await tx.conversacion.updateMany({
    where: { id, estado: EstadoConversacion.ABIERTA },
    data: {
      estado: EstadoConversacion.CERRADA,
      motivo_cierre: motivo,
      cerrada_en: ahora,
    },
  });
  if (cerradas > 0) {
    await registrarHecho(tx, {
      tipo: 'CONVERSACION_CERRADA',
      contrato_id: null,
      arrendador_id: conversacion.arrendador_id,
      unidad_id: null,
      quien: quienEs(quien.rol, quien.id),
      antes: null,
      despues: { conversacion: id, motivo },
    });
  }
  const cancelada = await cerrarVisita(tx, conversacion, quien, {
    de: VISITAS_EN_PIE,
    a: EstadoVisita.CANCELADA,
    ahora,
  });
  if (cerradas === 0 && !cancelada) return;
  const conVisita =
    cancelada !== null &&
    [cancelada.escogido ?? cancelada.horarios]
      .flat()
      .some((horario) => horario > ahora);
  const para = laOtraParte(quien.rol);
  const quienCerro =
    para === RolSolicitante.ARRENDADOR
      ? `Quien preguntó por «${conversacion.unidad_nombre}»`
      : 'Quien arrienda un lugar por el que preguntaste';
  await avisarSiempre(tx, para, conversacion, {
    tipo: TipoAlerta.CONVERSACION_CERRADA,
    mensaje: `${quienCerro} cerró su cuenta de RentCheck.${
      conVisita
        ? ` La visita quedó cancelada${para === RolSolicitante.INQUILINO ? ': no vayas' : ''}.`
        : ''
    } Todavía puedes leer la conversación.`,
  });
}

// ---- Quien arrienda ----

/**
 * Quita sus anuncios y cierra lo que siga abierto, cada cosa en su transacción y ANTES de bloquear la cuenta. Junto no se
 * puede: quien publica o pregunta toma la cuenta y después la unidad o el anuncio, y se trabarían. Repetirlo no hace nada.
 */
export async function quitarDelPortal(
  prisma: PrismaService,
  arrendadorId: string,
): Promise<void> {
  const anuncios = await prisma.anuncio.findMany({
    where: { arrendador_id: arrendadorId, cerrado_en: null },
    orderBy: { unidad_id: 'asc' },
    select: { id: true, unidad_id: true },
  });
  for (const { id, unidad_id } of anuncios) {
    await prisma.$transaction(async (tx) => {
      await bloquearUnidad(tx, unidad_id);
      await cerrarAnuncio(tx, id, {
        motivo: MotivoCierreAnuncio.LO_QUITO,
        quien: elArrendador(arrendadorId),
      });
    });
  }
  // Las que no se cierran con el anuncio: las que terminaron en contrato.
  const yo = deArrendador(arrendadorId);
  for (const id of await idsEnPie(prisma, yo)) {
    await prisma.$transaction((tx) => cerrarPorBaja(tx, id, yo));
  }
}

/** Con la cuenta bloqueada nadie publica ni pregunta: si queda algo, entró justo antes y hay que volver a quitarlo. */
export async function quedaEnElPortal(
  tx: Prisma.TransactionClient,
  arrendadorId: string,
): Promise<boolean> {
  const anuncios = await tx.anuncio.count({
    where: { arrendador_id: arrendadorId, cerrado_en: null },
  });
  return (
    anuncios > 0 ||
    (await tx.conversacion.count({
      where: enPie(deArrendador(arrendadorId)),
    })) > 0
  );
}

/** Lo que escribió. Con la cuenta bloqueada: no toca las filas de `Conversacion`, que otros bloquean antes que la cuenta. */
export async function olvidarLoPublicado(
  tx: Prisma.TransactionClient,
  arrendadorId: string,
): Promise<void> {
  await tx.anuncio.updateMany({
    where: { arrendador_id: arrendadorId },
    data: { titulo: null, descripcion: null, explicacion: null },
  });
  const suyas = { anuncio: { arrendador_id: arrendadorId } };
  // Lo que se dijo antes de un contrato es también de quien vivió ahí.
  await tx.mensajeConversacion.updateMany({
    where: {
      autor: RolSolicitante.ARRENDADOR,
      conversacion: {
        ...suyas,
        OR: [
          { contrato_id: null },
          { contrato: { estado: EstadoContrato.CANCELADO } },
        ],
      },
    },
    data: { texto: null },
  });
  // El nombre de otra persona.
  await tx.visita.updateMany({
    where: { conversacion: suyas, recibe: { not: null } },
    data: { recibe: null },
  });
  await tx.bloqueo.deleteMany({
    where: losQuePuso(deArrendador(arrendadorId)),
  });
}

// ---- Quien busca ----

/**
 * Todo en la transacción de la baja, con la fila de la cuenta ya bloqueada y todavía abierta: quien pregunta, escribe,
 * guarda o cierra un anuncio espera por ella. Las conversaciones se bloquean antes que sus mensajes, como hace la limpieza.
 */
export async function olvidarLoQueBuscaba(
  tx: Prisma.TransactionClient,
  inquilinoId: string,
): Promise<void> {
  const yo = deInquilino(inquilinoId);
  for (const id of await idsEnPie(tx, yo)) {
    await cerrarPorBaja(tx, id, yo);
  }
  const suyo = { inquilino_id: inquilinoId };
  await tx.historialCompartido.deleteMany({ where: suyo });
  // Lo que opinaron de esta persona solo lo veía ella. Lo que ella opinó del lugar se queda, sin dueño.
  await tx.opinion.deleteMany({
    where: { autor: RolSolicitante.ARRENDADOR, contrato: suyo },
  });
  await tx.conversacion.updateMany({
    where: suyo,
    data: {
      personas: null,
      mascota: null,
      codeudor: null,
      mudanza_desde: null,
      whatsapp_inquilino_en: null,
    },
  });
  // También en las que terminaron en contrato: lo acordado está en el contrato.
  await tx.mensajeConversacion.updateMany({
    where: { autor: RolSolicitante.INQUILINO, conversacion: suyo },
    data: { texto: null },
  });
  await tx.anuncioGuardado.deleteMany({ where: suyo });
  // Con sus coincidencias.
  await tx.busquedaGuardada.deleteMany({ where: suyo });
  await tx.bloqueo.deleteMany({ where: losQuePuso(yo) });
  // El reporte y su motivo se quedan: pueden avisar de un engaño.
  await tx.reporteAnuncio.updateMany({
    where: suyo,
    data: { texto: null },
  });
}
