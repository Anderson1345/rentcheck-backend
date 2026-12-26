import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ConceptoPago } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

/** `POST /pagos` escribe su cuerpo a mano porque lleva un archivo: usa estos mismos textos. */
export const QUE_ES_CONCEPTO =
  'SALDO_ANTERIOR: abona al saldo de antes. ARREGLO: paga un cobro aparte y pide `cobro_arreglo_id`. CUOTA_ACUERDO: paga una cuota de un acuerdo y pide `cuota_id`. En los tres, `periodo` no se tiene en cuenta. Sin él, CANON.';
export const QUE_ES_COBRO =
  'Solo con `concepto: ARREGLO`: el de `otros_cobros` que se paga.';
export const QUE_ES_CUOTA =
  'Solo con `concepto: CUOTA_ACUERDO`: la `cuota_que_toca` del acuerdo vigente. Se puede pagar en partes.';

/** Los 400 y 409 de lo que se paga, para las dos rutas que crean pagos. */
export const INVALIDOS_POR_CONCEPTO =
  'COBRO_INVALIDO (`cobro_arreglo_id` va si, y solo si, `concepto` es ARREGLO), CUOTA_INVALIDA (`cuota_id` va si, y solo si, `concepto` es CUOTA_ACUERDO)';
export const CONFLICTOS_POR_CONCEPTO =
  'MES_EN_ACUERDO (eso ya se paga en un acuerdo; `detalles.cuota_id` es la cuota que toca, o null). Con SALDO_ANTERIOR: SIN_SALDO_ANTERIOR o SUPERA_EL_SALDO (`detalles.pendiente_centavos`). Con ARREGLO: SIN_COBRO_POR_PAGAR (no está aceptado o ya se perdonó) o SUPERA_EL_COBRO (`detalles.pendiente_centavos`). Con CUOTA_ACUERDO: SIN_CUOTA_POR_PAGAR, CUOTA_ANTERIOR_PENDIENTE (`detalles.cuota_id` es la que hay que completar primero) o SUPERA_LA_CUOTA (`detalles.pendiente_centavos`)';

/** Lo que se paga, igual en el reporte del inquilino y en lo que anota el arrendador. */
export function QueSePaga() {
  return applyDecorators(
    ApiPropertyOptional({
      enum: ConceptoPago,
      enumName: 'ConceptoPago',
      description: QUE_ES_CONCEPTO,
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
      description: QUE_ES_COBRO,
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
      description: QUE_ES_CUOTA,
    }),
    IsOptional(),
    IsUUID(),
  );
}
