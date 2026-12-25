import { ConflictException } from '@nestjs/common';
import { AlcancePazYSalvo, TipoDocumentoEmitido } from '@prisma/client';
import { bloquearContrato } from '../contrato/reglas-contrato';
import type { ClienteDeTransaccion } from '../hecho/registrar-hecho';

/**
 * 409 si un paz y salvo COMPLETO vigente, emitido después de la factura, es de un contrato que la usa: el suyo o, si es
 * compartida, uno con parte en el último reparto o en el que valía al emitirlo (sacarlo después del reparto no sirve
 * para anularla).
 *
 * Quien llama ya bloqueó el contrato de la factura propia, o el inmueble de la compartida. Aquí se bloquean los
 * contratos con parte, que es lo que bloquea la emisión: si se cruzan, uno espera al otro y ve lo que hizo.
 */
export async function exigirSinPazYSalvoCompleto(
  tx: ClienteDeTransaccion,
  factura: { id: string; contrato_id: string | null; creado_en: Date },
  /** Al rehacer un reparto: los contratos que quedarían con parte también cuentan. */
  alRehacer?: { contratos: string[] },
): Promise<void> {
  const repartos = factura.contrato_id
    ? []
    : await tx.repartoFactura.findMany({
        where: { factura_id: factura.id },
        orderBy: { version: 'desc' },
        select: {
          creado_en: true,
          partes: {
            where: { contrato_id: { not: null } },
            select: { contrato_id: true },
          },
        },
      });
  const conParte = (reparto: (typeof repartos)[number] | undefined) =>
    (reparto?.partes ?? []).map((p) => p.contrato_id!);
  // Siempre en el mismo orden: dos anulaciones a la vez no se traban.
  const nuevos = alRehacer?.contratos ?? [];
  const contratos = [
    ...new Set([...repartos.flatMap(conParte), ...nuevos]),
  ].sort();
  for (const id of contratos) await bloquearContrato(tx, id);

  const emitidos = await tx.documentoEmitido.findMany({
    where: {
      contrato_id: {
        in: factura.contrato_id ? [factura.contrato_id] : contratos,
      },
      tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
      alcance: AlcancePazYSalvo.COMPLETO,
      anulado_en: null,
      emitido_en: { gte: factura.creado_en },
    },
    select: { contrato_id: true, emitido_en: true },
  });
  const cubierta = emitidos.some(
    ({ contrato_id, emitido_en }) =>
      factura.contrato_id !== null ||
      nuevos.includes(contrato_id) ||
      [repartos.at(0), repartos.find((r) => r.creado_en <= emitido_en)].some(
        (reparto) => conParte(reparto).includes(contrato_id),
      ),
  );
  if (cubierta) {
    throw new ConflictException({
      codigo: 'FACTURA_CUBIERTA_POR_PAZ_Y_SALVO',
      mensaje: `Después de esta factura salió un paz y salvo completo que la cubre: ya no se puede ${alRehacer ? 'cambiar cómo se reparte' : 'anular'}.`,
    });
  }
}
