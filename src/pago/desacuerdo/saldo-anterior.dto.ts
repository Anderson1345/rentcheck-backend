import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { SaldoAnteriorDto } from '../../common/dto-saldo-anterior';
import { DesacuerdoDto } from './dto';

export class SaldoAnteriorDetalleDto extends SaldoAnteriorDto {
  /** El desacuerdo más reciente sobre el saldo, abierto o cerrado; null si nunca hubo. */
  @ApiProperty({ type: () => DesacuerdoDto, nullable: true })
  desacuerdo!: DesacuerdoDto | null;
}

export class CorregirSaldoDto {
  /** El saldo como debe quedar, en centavos. No puede ser menor que lo ya abonado. */
  @ApiProperty({ minimum: 0, example: 30000000 })
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  saldo_anterior_centavos!: number;
}
