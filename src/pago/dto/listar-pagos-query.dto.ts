import { EstadoPago } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

export class ListarPagosQueryDto {
  @IsOptional()
  @IsEnum(EstadoPago)
  estado?: EstadoPago;

  /** Solo los pagos de ese contrato (404 si no es del arrendador). */
  @IsOptional()
  @IsUUID()
  contratoId?: string;
}
