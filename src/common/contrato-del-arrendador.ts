import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/** 404 si el contrato no existe o no es del arrendador (Contrato → Unidad → Inmueble), sin distinguir la causa. */
export async function exigirContratoDelArrendador(
  prisma: Pick<PrismaService, 'contrato'>,
  arrendadorId: string,
  contratoId: string,
): Promise<void> {
  const contrato = await prisma.contrato.findFirst({
    where: {
      id: contratoId,
      unidad: { inmueble: { arrendador_id: arrendadorId } },
    },
    select: { id: true },
  });
  if (!contrato) {
    throw new NotFoundException('Contrato no encontrado.');
  }
}
