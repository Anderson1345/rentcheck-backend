import { type Prisma, QuienQuitoAyudante, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import {
  type ClienteDeTransaccion,
  elArrendador,
  registrarHecho,
} from '../hecho/registrar-hecho';

const { DUENO, AYUDANTE } = QuienQuitoAyudante;

interface Acceso {
  id: string;
  arrendador_id: string;
  ayudante_id: string | null;
}

/**
 * Cierra un acceso vivo, en la transacción de quien llama. Espera a lo que esa persona esté guardando en este momento. `false`
 * si ya no estaba vivo. A la otra parte se le dice, si la hay.
 */
export async function cerrarAcceso(
  tx: ClienteDeTransaccion,
  { id, arrendador_id, ayudante_id }: Acceso,
  quien: string,
  mensajes: Record<QuienQuitoAyudante, string>,
  ahora: Date,
): Promise<boolean> {
  const por = arrendador_id === quien ? DUENO : AYUDANTE;
  const { count } = await tx.accesoAyudante.updateMany({
    where: { id, quitado_en: null },
    data: { quitado_en: ahora, quitado_por: por },
  });
  if (count === 0) return false;
  await registrarHecho(tx, {
    tipo: 'AYUDANTE_QUITADO',
    contrato_id: null,
    arrendador_id,
    unidad_id: null,
    quien: elArrendador(quien),
    antes: null,
    despues: { acceso: id, por },
  });
  // Sus copias ya no se ven (`DE_ACCESOS_VIVOS`); leídas, además se borran solas a los 60 días.
  await tx.alerta.updateMany({
    where: { acceso_ayudante_id: id, leida: false },
    data: { leida: true, leida_en: ahora },
  });
  const laOtra = por === DUENO ? ayudante_id : arrendador_id;
  if (laOtra) {
    await crearAlerta(tx, {
      arrendador_id: laOtra,
      tipo: TipoAlerta.AYUDANTE_SE_CERRO,
      mensaje: mensajes[por],
    });
  }
  return true;
}

/** El aviso al dueño cuando alguien acepta. */
export const yaTePuedeAyudar = (quien: string | null) =>
  `${quien ?? 'Una persona'} ya te puede ayudar con tus arriendos.`;

/**
 * La baja de una cuenta, en su transacción y con la cuenta ya bloqueada: cierra lo que siga vivo, por cualquiera de los dos
 * lados, y olvida cómo le decían a cada quien (BK4 J3).
 */
export async function cerrarAccesosPorBaja(
  tx: Prisma.TransactionClient,
  cuentaId: string,
  ahora: Date,
): Promise<void> {
  const suyos = {
    OR: [{ arrendador_id: cuentaId }, { ayudante_id: cuentaId }],
  };
  const vivos = await tx.$queryRaw<
    Acceso[]
  >`SELECT id, arrendador_id, ayudante_id FROM "AccesoAyudante"
    WHERE quitado_en IS NULL AND (arrendador_id = ${cuentaId}::uuid OR ayudante_id = ${cuentaId}::uuid)
    ORDER BY id FOR NO KEY UPDATE`;
  for (const acceso of vivos) {
    await cerrarAcceso(
      tx,
      acceso,
      cuentaId,
      {
        DUENO:
          'La persona a la que le ayudabas con sus arriendos cerró su cuenta.',
        AYUDANTE:
          'Una persona que te ayudaba con tus arriendos cerró su cuenta.',
      },
      ahora,
    );
  }
  // También en el aviso que lo decía.
  const nombres = await tx.accesoAyudante.findMany({
    where: { ...suyos, aceptado_en: { not: null }, nombre: { not: null } },
    select: { arrendador_id: true, nombre: true },
  });
  for (const { arrendador_id, nombre } of nombres) {
    await tx.alerta.updateMany({
      where: {
        arrendador_id,
        tipo: TipoAlerta.AYUDANTE_ACEPTO,
        mensaje: yaTePuedeAyudar(nombre),
      },
      data: { mensaje: yaTePuedeAyudar(null) },
    });
  }
  await tx.accesoAyudante.updateMany({
    where: suyos,
    data: { nombre: null },
  });
}
