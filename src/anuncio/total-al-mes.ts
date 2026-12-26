import { AdministracionUnidad, TipoUnidad, type Unidad } from '@prisma/client';
import type {
  RenglonDelMesDto,
  TotalDelMesDto,
} from './dto/anuncio-publico.dto';

export type FichaDelTotal = Pick<
  Unidad,
  | 'tipo'
  | 'canon_base_centavos'
  | 'administracion'
  | 'administracion_centavos'
  | 'servicios_incluidos'
  | 'servicios_estimado_centavos'
>;

/**
 * Cuánto se paga al mes con todo (BK3 H2). ÚNICA regla del total; la búsqueda la repite en SQL y una prueba las compara:
 *
 *   arriendo
 *   + administración, solo si va APARTE
 *   + servicios estimados, solo si NO van incluidos y no es un parqueadero (a uno no se le preguntan)
 *
 * Un valor sin responder suma cero y no lleva renglón: no se dice que algo vale cero si nadie lo ha dicho.
 */
export function totalAlMes(ficha: FichaDelTotal): TotalDelMesDto {
  const renglones: RenglonDelMesDto[] = [
    {
      concepto: 'ARRIENDO',
      valor_centavos: ficha.canon_base_centavos,
      incluido: false,
      origen: 'DECLARADO',
    },
  ];
  const administracion = {
    concepto: 'ADMINISTRACION',
    origen: 'DECLARADO',
  } as const;
  if (ficha.administracion === AdministracionUnidad.APARTE) {
    if (ficha.administracion_centavos !== null) {
      renglones.push({
        ...administracion,
        valor_centavos: ficha.administracion_centavos,
        incluido: false,
      });
    }
  } else if (ficha.administracion !== null) {
    renglones.push({
      ...administracion,
      valor_centavos: 0,
      incluido: ficha.administracion === AdministracionUnidad.INCLUIDA,
    });
  }
  const servicios = { concepto: 'SERVICIOS', origen: 'ESTIMADO' } as const;
  if (ficha.tipo !== TipoUnidad.PARQUEADERO) {
    if (ficha.servicios_incluidos === true) {
      renglones.push({ ...servicios, valor_centavos: 0, incluido: true });
    } else if (
      ficha.servicios_incluidos === false &&
      ficha.servicios_estimado_centavos !== null
    ) {
      renglones.push({
        ...servicios,
        valor_centavos: ficha.servicios_estimado_centavos,
        incluido: false,
      });
    }
  }
  return {
    total_centavos: renglones.reduce((suma, r) => suma + r.valor_centavos, 0),
    renglones,
  };
}

/** Se respondió todo lo que hace falta para saber el total. */
const totalCompleto = (ficha: FichaDelTotal) =>
  ficha.canon_base_centavos > 0 &&
  totalAlMes(ficha).renglones.length ===
    (ficha.tipo === TipoUnidad.PARQUEADERO ? 2 : 3);

/** Borrar un valor de la ficha no es bajar el precio, ni volver a ponerlo. */
export function bajoElTotal(
  antes: FichaDelTotal,
  despues: FichaDelTotal,
): boolean {
  return (
    totalCompleto(antes) &&
    totalCompleto(despues) &&
    totalAlMes(despues).total_centavos < totalAlMes(antes).total_centavos
  );
}
