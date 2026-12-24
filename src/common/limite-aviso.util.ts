import { TipoPlantillaContrato } from '@prisma/client';
import { sumarMesesUTC } from './fechas-contrato.util';

/** Ley 820 de 2003, arts. 22 y 24: el aviso escrito para no seguir va al menos 3 meses antes. */
const MESES_DE_AVISO = 3;

/**
 * Último día para avisar que un contrato de vivienda no sigue cuando termine su plazo. null para local o parqueadero:
 * la Ley 820 no los cubre y manda lo que diga el contrato.
 */
export function limiteDeAviso(contrato: {
  fecha_fin: Date;
  tipo_plantilla: TipoPlantillaContrato;
}): Date | null {
  return contrato.tipo_plantilla ===
    TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
    ? sumarMesesUTC(contrato.fecha_fin, -MESES_DE_AVISO)
    : null;
}
