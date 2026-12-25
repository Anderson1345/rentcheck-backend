import type { Prisma } from '@prisma/client';
import {
  cuotasConEstado,
  cuotaVencida,
  laQueToca,
  loQueCubrio,
  SELECT_ACUERDOS_PARA_CUENTA,
  sinPagos,
} from '../common/acuerdo-cuenta.util';
import { sumar } from '../common/sumar';
import type { AcuerdoDto } from './dto/acuerdo.dto';

export const SELECT_ACUERDO = {
  ...SELECT_ACUERDOS_PARA_CUENTA.select,
  propuesto_por: true,
  terminar_pedido_por: true,
  anterior_id: true,
  propuesto_en: true,
  aceptado_en: true,
  cerrado_en: true,
} satisfies Prisma.AcuerdoPagoSelect;

type Acuerdo = Prisma.AcuerdoPagoGetPayload<{ select: typeof SELECT_ACUERDO }>;

/** Igual para los dos: aquí no hay nada que una parte no pueda ver. */
export function vistaDeAcuerdo(acuerdo: Acuerdo, hoy: Date): AcuerdoDto {
  const cuotas = cuotasConEstado(acuerdo.cuotas, hoy);
  const vigente = acuerdo.estado === 'VIGENTE';
  const total_centavos = sumar(cuotas.map((c) => c.valor_centavos));
  const pagado_centavos = sumar(cuotas.map((c) => c.pagado_centavos));
  return {
    ...acuerdo,
    total_centavos,
    pagado_centavos,
    pendiente_centavos: total_centavos - pagado_centavos,
    cubiertos: loQueCubrio(acuerdo),
    cuotas: cuotas.map(sinPagos),
    cuota_que_toca: vigente ? laQueToca(cuotas) : null,
    con_cuota_vencida: vigente && cuotas.some(cuotaVencida),
  };
}
