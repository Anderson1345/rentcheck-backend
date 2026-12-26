import {
  type Anuncio,
  EstadoAnuncio,
  MotivoCierreAnuncio,
} from '@prisma/client';

// Las dos únicas cosas que se dicen de un anuncio que ya no se ve. Nunca cuál fue la razón: que esté pausado, por
// confirmar, en revisión o cerrado por reportes es asunto de quien publicó.
export const YA_SE_ARRENDO = 'Ya se arrendó';
export const NO_DISPONIBLE = 'Ahora no está disponible';

export const yaSeArrendo = ({
  estado,
  motivo_cierre,
}: Pick<Anuncio, 'estado' | 'motivo_cierre'>): boolean =>
  estado === EstadoAnuncio.CERRADO &&
  motivo_cierre === MotivoCierreAnuncio.SE_ARRENDO;
