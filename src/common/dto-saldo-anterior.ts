import { ApiProperty } from '@nestjs/swagger';

/** Lo que se debía cuando el arriendo entró a RentCheck, en centavos. No es un mes ni pone el contrato en mora. */
export class SaldoAnteriorDto {
  @ApiProperty({ example: 70000000 })
  inicial!: number;

  /** Suma de los abonos aprobados. */
  @ApiProperty()
  pagado!: number;

  @ApiProperty()
  pendiente!: number;

  /** El inquilino no está de acuerdo con el saldo y el desacuerdo sigue abierto. */
  @ApiProperty()
  en_desacuerdo!: boolean;
}
