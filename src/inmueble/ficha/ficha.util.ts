import { Prisma, TipoUnidad, UsoPermitido } from '@prisma/client';

/** Hasta cuántas fotos puede tener la ficha de una unidad a la vez. */
export const MAX_FOTOS_FICHA = 20;

/** Carpeta de las fotos de la ficha: nunca la comparte un contrato. */
export const prefijoFotoFicha = (inmuebleId: string, unidadId: string) =>
  `inmuebles/${inmuebleId}/unidades/${unidadId}/ficha/`;

/** Lo que se responde una sola vez de una unidad (BK1 F6). En todos, `null` es «sin responder». */
export const SELECT_DATOS_FICHA = {
  metros_cuadrados: true,
  numero_habitaciones: true,
  numero_banos: true,
  ocupantes_maximos: true,
  acepta_mascotas: true,
  piso: true,
  amoblado: true,
  parqueadero: true,
  administracion: true,
  administracion_centavos: true,
  servicios_incluidos: true,
  servicios_estimado_centavos: true,
  respaldo_pedido: true,
  disponible_desde: true,
  ascensor: true,
} as const satisfies Prisma.UnidadSelect;

export type FilaFicha = Prisma.UnidadGetPayload<{
  select: typeof SELECT_DATOS_FICHA;
}>;

/** Los datos como viajan y como se guardan en un JSON: el área en número y la fecha en `AAAA-MM-DD`. */
export type DatosFicha = Omit<
  FilaFicha,
  'metros_cuadrados' | 'disponible_desde'
> & { metros_cuadrados: number | null; disponible_desde: string | null };

export const CAMPOS_FICHA = Object.keys(
  SELECT_DATOS_FICHA,
) as (keyof DatosFicha)[];

/** Solo los campos de la ficha, aunque la fila traiga más. */
export function datosDeFicha(fila: FilaFicha): DatosFicha {
  return {
    metros_cuadrados: fila.metros_cuadrados?.toNumber() ?? null,
    numero_habitaciones: fila.numero_habitaciones,
    numero_banos: fila.numero_banos,
    ocupantes_maximos: fila.ocupantes_maximos,
    acepta_mascotas: fila.acepta_mascotas,
    piso: fila.piso,
    amoblado: fila.amoblado,
    parqueadero: fila.parqueadero,
    administracion: fila.administracion,
    administracion_centavos: fila.administracion_centavos,
    servicios_incluidos: fila.servicios_incluidos,
    servicios_estimado_centavos: fila.servicios_estimado_centavos,
    respaldo_pedido: fila.respaldo_pedido,
    disponible_desde: fila.disponible_desde?.toISOString().slice(0, 10) ?? null,
    ascensor: fila.ascensor,
  };
}

/** El ascensor se puede decir, pero no se exige (BK3 H2). */
type CampoExigido = Exclude<keyof DatosFicha, 'ascensor'>;
const CAMPOS_EXIGIDOS = CAMPOS_FICHA.filter(
  (campo): campo is CampoExigido => campo !== 'ascensor',
);
export type FaltaDeFicha = CampoExigido | 'fotos';
export const FALTAS_POSIBLES: FaltaDeFicha[] = [...CAMPOS_EXIGIDOS, 'fotos'];

/** Lo que no se pregunta según lo que sea el lugar: a un parqueadero no se le preguntan habitaciones. */
export function noAplica(
  tipo: TipoUnidad,
  uso: UsoPermitido,
): (keyof DatosFicha)[] {
  if (tipo === TipoUnidad.PARQUEADERO) {
    return [
      'numero_habitaciones',
      'numero_banos',
      'ocupantes_maximos',
      'acepta_mascotas',
      'amoblado',
      'parqueadero',
      'servicios_incluidos',
      'servicios_estimado_centavos',
    ];
  }
  if (uso === UsoPermitido.COMERCIAL) {
    return [
      'numero_habitaciones',
      'ocupantes_maximos',
      'acepta_mascotas',
      'amoblado',
    ];
  }
  return tipo === TipoUnidad.CASA ? ['piso'] : [];
}

/**
 * Lo que está sin responder, y solo eso: «No», cero y «no hay» son respuestas. Los dos valores solo se piden cuando la
 * respuesta anterior los hace necesarios.
 */
export function faltanDeFicha(
  datos: DatosFicha,
  unidad: { tipo: TipoUnidad; uso_permitido: UsoPermitido },
  cantidadDeFotos: number,
): FaltaDeFicha[] {
  const fuera = new Set(noAplica(unidad.tipo, unidad.uso_permitido));
  if (datos.administracion !== 'APARTE') fuera.add('administracion_centavos');
  if (datos.servicios_incluidos !== false) {
    fuera.add('servicios_estimado_centavos');
  }
  const faltan: FaltaDeFicha[] = CAMPOS_EXIGIDOS.filter(
    (campo) => datos[campo] === null && !fuera.has(campo),
  );
  if (cantidadDeFotos === 0) faltan.push('fotos');
  return faltan;
}

/** Lo que se guarda en `Contrato.ficha_al_crear`. Se llama con la unidad ya bloqueada. */
export async function fichaAlCrear(
  tx: Prisma.TransactionClient,
  unidadId: string,
): Promise<Prisma.InputJsonObject> {
  const { tipo, uso_permitido, ...datos } = await tx.unidad.findUniqueOrThrow({
    where: { id: unidadId },
    select: { ...SELECT_DATOS_FICHA, tipo: true, uso_permitido: true },
  });
  return { tipo, uso_permitido, ...datosDeFicha(datos) };
}
