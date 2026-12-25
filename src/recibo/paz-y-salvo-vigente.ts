import { ConflictException } from '@nestjs/common';
import { TipoDocumentoEmitido } from '@prisma/client';
import type { ClienteDeTransaccion } from '../hecho/registrar-hecho';

/**
 * 409 si el contrato tiene un paz y salvo vigente, de cánones o completo: los dos dicen que no se debe nada, y el saldo
 * de antes es parte de eso (BK2 G1). Quien llama ya bloqueó el contrato.
 */
export async function exigirSaldoSinPazYSalvo(
  tx: ClienteDeTransaccion,
  contratoId: string,
): Promise<void> {
  const vigentes = await tx.documentoEmitido.count({
    where: {
      contrato_id: contratoId,
      tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
      anulado_en: null,
    },
  });
  if (vigentes > 0) {
    throw new ConflictException({
      codigo: 'SALDO_CUBIERTO_POR_PAZ_Y_SALVO',
      mensaje:
        'Este contrato tiene un paz y salvo vigente: el saldo de antes ya no se puede cambiar.',
    });
  }
}
