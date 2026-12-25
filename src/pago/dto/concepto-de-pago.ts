import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ConceptoPago } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

/** Lo que se paga, igual en el reporte del inquilino y en lo que anota el arrendador. */
export function QueSePaga() {
  return applyDecorators(
    ApiPropertyOptional({
      enum: ConceptoPago,
      enumName: 'ConceptoPago',
      description:
        'SALDO_ANTERIOR: abona al saldo de antes. ARREGLO: paga un cobro aparte y pide `cobro_arreglo_id`. CUOTA_ACUERDO: paga una cuota de un acuerdo y pide `cuota_id`. En los tres, `periodo` no se tiene en cuenta. Sin él, CANON.',
    }),
    IsOptional(),
    IsEnum(ConceptoPago),
  );
}

export function QueCobro() {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      format: 'uuid',
      description:
        'Solo con `concepto: ARREGLO`: el de `otros_cobros` que se paga.',
    }),
    IsOptional(),
    IsUUID(),
  );
}

export function QueCuota() {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      format: 'uuid',
      description:
        'Solo con `concepto: CUOTA_ACUERDO`: la `cuota_que_toca` del acuerdo vigente. Se puede pagar en partes.',
    }),
    IsOptional(),
    IsUUID(),
  );
}
