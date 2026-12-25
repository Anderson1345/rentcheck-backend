import { EstadoSolicitudMantenimiento } from '@prisma/client';
import { IsIn } from 'class-validator';
import { CostoYQuienDto } from './arreglo.dto';

/** Al resolver acepta además cuánto costó y quién lo arregló (BK2 G2). */
export class ActualizarEstadoSolicitudMantenimientoDto extends CostoYQuienDto {
  @IsIn([
    EstadoSolicitudMantenimiento.EN_PROCESO,
    EstadoSolicitudMantenimiento.RESUELTO,
  ])
  estado!: EstadoSolicitudMantenimiento;
}
