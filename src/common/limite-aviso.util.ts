import { TipoPlantillaContrato } from '@prisma/client';
import { sumarDiasUTC, sumarMesesUTC } from './fechas-contrato.util';

/** Ley 820 de 2003, arts. 22 y 24: el aviso escrito para no seguir va al menos 3 meses antes. */
const MESES_DE_AVISO = 3;

/**
 * Último día para avisar que un contrato de vivienda no sigue cuando termine su plazo. null para local o parqueadero:
 * la Ley 820 no los cubre y manda lo que diga el contrato.
 *
 * Es un plazo de la ley: si el mes es más largo se queda en el mismo día (30 de junio → 30 de marzo) y no pasa al último,
 * como hace `sumarMesesUTC` con los contratos.
 */
export function limiteDeAviso(contrato: {
  fecha_fin: Date;
  tipo_plantilla: TipoPlantillaContrato;
}): Date | null {
  return contrato.tipo_plantilla ===
    TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
    ? mismoDiaAntes(contrato.fecha_fin)
    : null;
}

function mismoDiaAntes(fecha: Date): Date {
  const antes = sumarMesesUTC(fecha, -MESES_DE_AVISO);
  const deMas = antes.getUTCDate() - fecha.getUTCDate();
  return deMas > 0 ? sumarDiasUTC(antes, -deMas) : antes;
}
