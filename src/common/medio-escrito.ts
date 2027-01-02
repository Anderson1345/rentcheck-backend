import { MedioPago } from '@prisma/client';
import { IsIn } from 'class-validator';

/** Los que puede escribir una persona. EN_LINEA lo pone solo el servidor, al aprobarse un pago de prueba (BK4 J6). */
export const MEDIOS_QUE_SE_ESCRIBEN = Object.values(MedioPago).filter(
  (medio) => medio !== MedioPago.EN_LINEA,
);

/** En todo cuerpo que reciba cómo se pagó, en lugar de `@IsEnum(MedioPago)`. */
export const MedioEscrito = () => IsIn(MEDIOS_QUE_SE_ESCRIBEN);
