import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { NoEsFechaFutura } from '../../../common/validadores-fecha';

/** Campos de texto del formulario multipart de `POST /pagos/leer-comprobante` (el archivo va aparte). */
export class LeerComprobanteDto {
  @IsUUID()
  contratoId!: string;

  /** Mes que cubre el pago; sin él, el período no pagado más antiguo (igual que `POST /pagos`). */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  periodo?: Date;

  /** Lo que la persona ya escribió en el formulario (para cruzarlo con lo leído). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  monto_centavos?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @NoEsFechaFutura()
  fecha_reportada?: Date;
}
