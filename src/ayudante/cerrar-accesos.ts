import { type Prisma, QuienQuitoAyudante, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';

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
    { id: string; arrendador_id: string; ayudante_id: string | null }[]
  >`SELECT id, arrendador_id, ayudante_id FROM "AccesoAyudante"
    WHERE quitado_en IS NULL AND (arrendador_id = ${cuentaId}::uuid OR ayudante_id = ${cuentaId}::uuid)
    ORDER BY id FOR UPDATE`;
  for (const { id, arrendador_id, ayudante_id } of vivos) {
    const por =
      arrendador_id === cuentaId
        ? QuienQuitoAyudante.DUENO
        : QuienQuitoAyudante.AYUDANTE;
    await tx.accesoAyudante.update({
      where: { id },
      data: { quitado_en: ahora, quitado_por: por },
    });
    await registrarHecho(tx, {
      tipo: 'AYUDANTE_QUITADO',
      contrato_id: null,
      arrendador_id,
      unidad_id: null,
      quien: elArrendador(cuentaId),
      antes: null,
      despues: { acceso: id, por },
    });
    const laOtra = arrendador_id === cuentaId ? ayudante_id : arrendador_id;
    if (laOtra) {
      await crearAlerta(tx, {
        arrendador_id: laOtra,
        tipo: TipoAlerta.AYUDANTE_SE_CERRO,
        mensaje:
          por === QuienQuitoAyudante.DUENO
            ? 'La persona a la que le ayudabas con sus arriendos cerró su cuenta.'
            : 'Una persona que te ayudaba con tus arriendos cerró su cuenta.',
      });
    }
  }
  await tx.accesoAyudante.updateMany({
    where: suyos,
    data: { nombre: null },
  });
}
