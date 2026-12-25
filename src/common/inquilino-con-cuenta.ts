import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Lo que necesita el sí del inquilino solo se le pide si puede darlo desde su cuenta: contrato vinculado y cuenta
 * abierta (BK2 R12). Un enlace privado no sirve para esto.
 */
export async function exigirInquilinoConCuenta(
  cliente: Pick<Prisma.TransactionClient, 'contrato'>,
  contratoId: string,
): Promise<void> {
  const { vinculado_en, inquilino } = await cliente.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: { vinculado_en: true, inquilino: { select: { baja_en: true } } },
  });
  if (vinculado_en === null || inquilino.baja_en !== null) {
    throw new ConflictException({
      codigo: 'INQUILINO_SIN_CUENTA',
      mensaje:
        'Quien vive ahí tiene que responder desde su cuenta, y todavía no la tiene en este contrato.',
    });
  }
}
