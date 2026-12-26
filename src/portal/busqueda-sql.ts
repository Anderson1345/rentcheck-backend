import { Prisma } from '@prisma/client';
import { lugarPublico } from '../anuncio/texto-con-datos';
import {
  DIAS_VISIBLE_SIN_CONFIRMAR,
  type FiltrosPortal,
} from '../anuncio/tipos';
import { claveDeCiudadSql, claveDeLugarSql } from './lugares';

// Las reglas de `visibilidad.ts` y de `total-al-mes.ts`, dichas en SQL para buscar entre miles (BK3 H4). La regla es la de
// allá: aquí se repite y `test/portal-reglas.e2e-spec.ts` compara las dos con cientos de fichas al azar. Si cambias una,
// cambia la otra.

type Lector = Pick<Prisma.TransactionClient, '$queryRaw'>;

/**
 * De dónde sale todo: `a` es el anuncio, `u` su unidad e `i` su inmueble. El `OFFSET 0` obliga a buscar el inmueble de cada
 * anuncio por su id: sin él, la base cree que con muchos filtros queda un solo anuncio y recorre todos los inmuebles, con
 * sus textos, una vez por cada uno (700 ms en vez de 40).
 */
export const TABLAS_DEL_ANUNCIO = Prisma.sql`"Anuncio" a
  JOIN "Unidad" u ON u.id = a.unidad_id
  CROSS JOIN LATERAL (
    SELECT id, ciudad, localidad, barrio FROM "Inmueble" WHERE id = u.inmueble_id OFFSET 0
  ) i`;

/** `totalAlMes`. En bigint: los tres valores sumados pueden no caber en 32 bits. */
export const TOTAL_AL_MES_SQL = Prisma.sql`(
  u.canon_base_centavos::bigint
  + CASE WHEN u.administracion = 'APARTE' THEN COALESCE(u.administracion_centavos, 0) ELSE 0 END
  + CASE WHEN u.tipo <> 'PARQUEADERO' AND u.servicios_incluidos = false
         THEN COALESCE(u.servicios_estimado_centavos, 0) ELSE 0 END)`;

/** Lo que no se le pregunta a un parqueadero ni a un comercio (`noAplica`). */
const ES_PARA_VIVIR = Prisma.sql`(u.tipo <> 'PARQUEADERO' AND u.uso_permitido <> 'COMERCIAL')`;
const NO_ES_PARQUEADERO = Prisma.sql`(u.tipo <> 'PARQUEADERO')`;

/** `faltanDelLugar(...)` está vacío. */
const FICHA_COMPLETA = Prisma.sql`(
  u.canon_base_centavos > 0
  AND u.metros_cuadrados IS NOT NULL
  AND u.administracion IS NOT NULL
  AND (u.administracion <> 'APARTE' OR u.administracion_centavos IS NOT NULL)
  AND u.respaldo_pedido IS NOT NULL
  AND u.disponible_desde IS NOT NULL
  AND (u.piso IS NOT NULL OR (u.tipo = 'CASA' AND u.uso_permitido <> 'COMERCIAL'))
  AND (u.tipo = 'PARQUEADERO' OR (
    u.numero_banos IS NOT NULL
    AND u.parqueadero IS NOT NULL
    AND u.servicios_incluidos IS NOT NULL
    AND (u.servicios_incluidos OR u.servicios_estimado_centavos IS NOT NULL)))
  AND (NOT ${ES_PARA_VIVIR} OR (
    u.numero_habitaciones IS NOT NULL
    AND u.ocupantes_maximos IS NOT NULL
    AND u.acepta_mascotas IS NOT NULL
    AND u.amoblado IS NOT NULL)))`;

/** `libreDesde(...).ocupada`: un contrato programado, o uno activo sin salida segura. */
const OCUPADA = Prisma.sql`EXISTS (
  SELECT 1 FROM "Contrato" c
  WHERE c.unidad_id = u.id
    AND (c.estado = 'PROGRAMADO' OR (
      c.estado = 'ACTIVO'
      AND c."terminacionAnticipadaConfirmadaEn" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "AvisoNoRenovacion" av
        WHERE av.contrato_id = c.id AND av.cancelado_en IS NULL))))`;

/** `conAlguienViviendo`: la foto `f` se tomó entre el primer y el último día de un contrato. */
const CON_ALGUIEN_VIVIENDO = Prisma.sql`EXISTS (
  SELECT 1 FROM "Contrato" h
  WHERE h.unidad_id = u.id
    AND h.estado NOT IN ('PROGRAMADO', 'CANCELADO')
    AND h.fecha_inicio <= (f.tomada_en AT TIME ZONE 'America/Bogota')::date
    AND (h.estado = 'ACTIVO' OR (f.tomada_en AT TIME ZONE 'America/Bogota')::date <=
      CASE WHEN h.estado = 'TERMINADO_ANTICIPADAMENTE'
        THEN LEAST(h.fecha_fin, COALESCE(h.terminacion_fecha_efectiva,
          (h."terminacionAnticipadaConfirmadaEn" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Bogota')::date))
        ELSE h.fecha_fin END))`;

/** `fotosQueSalen(...)` trae al menos una. */
const CON_FOTO = Prisma.sql`EXISTS (
  SELECT 1 FROM "FotoUnidad" f
  WHERE f.unidad_id = u.id
    AND f.retirada_en IS NULL
    AND f.visible
    AND f.sin_ubicacion_en IS NOT NULL
    AND starts_with(f.ruta, 'inmuebles/' || i.id || '/unidades/' || u.id || '/ficha/')
    AND (f.mostrar_habitada_en IS NOT NULL OR NOT ${CON_ALGUIEN_VIVIENDO}))`;

const VIGENCIA_MS = DIAS_VISIBLE_SIN_CONFIRMAR * 24 * 60 * 60 * 1000;

/** `visibilidadDe(...).se_ve`. Va siempre con `TABLAS_DEL_ANUNCIO`. */
export const seVeSql = (ahora: Date): Prisma.Sql => Prisma.sql`(
  a.estado = 'PUBLICADO'
  AND a.oculto_en IS NULL
  AND a.confirmado_en > ${new Date(ahora.getTime() - VIGENCIA_MS)}
  AND ${FICHA_COMPLETA}
  AND NOT ${OCUPADA}
  AND ${CON_FOTO})`;

/** El lugar tiene algo que contar: un arriendo terminado o un arreglo resuelto. ÚNICA regla de `con_historia`. */
const conHistoriaSql = (unidadId: Prisma.Sql): Prisma.Sql => Prisma.sql`(
  EXISTS (
    SELECT 1 FROM "Contrato" t
    WHERE t.unidad_id = ${unidadId} AND t.estado IN ('VENCIDO', 'TERMINADO_ANTICIPADAMENTE'))
  OR EXISTS (
    SELECT 1 FROM "SolicitudMantenimiento" s
    WHERE s.unidad_id = ${unidadId} AND s.estado = 'RESUELTO'))`;

export async function tieneHistoria(
  db: Lector,
  unidadId: string,
): Promise<boolean> {
  const [{ tiene }] = await db.$queryRaw<{ tiene: boolean }[]>`
    SELECT ${conHistoriaSql(Prisma.sql`${unidadId}::uuid`)} AS tiene`;
  return tiene;
}

/** Un lugar que trae un celular o una dirección no se muestra (`lugarPublico`), así que tampoco se puede buscar. */
const sePuedeBuscar = (lugar: string) => lugarPublico(lugar) !== null;

function condicionDeZonas(zonas: string[]): Prisma.Sql {
  const claves = zonas
    .filter(sePuedeBuscar)
    .map((zona) => claveDeLugarSql(Prisma.sql`${zona}::text`));
  if (claves.length === 0) return Prisma.sql`false`;
  const lista = Prisma.join(claves);
  return Prisma.sql`(
    ${claveDeLugarSql(Prisma.sql`i.barrio`)} IN (${lista})
    OR ${claveDeLugarSql(Prisma.sql`i.localidad`)} IN (${lista}))`;
}

/**
 * ÚNICA traducción de `FiltrosPortal` a SQL: la usan la búsqueda y «Avísame». Va con `TABLAS_DEL_ANUNCIO`. Se busca por lo
 * que el anuncio muestra: un dato que quedó de cuando el lugar era otra cosa no cuenta. `true` es que sí, `false` que no, y
 * lo que nadie ha respondido no casa con ninguno de los dos.
 */
export function condicionesDeFiltros(filtros: FiltrosPortal): Prisma.Sql {
  const condiciones: Prisma.Sql[] = [];
  const si = <T>(valor: T | null | undefined, en: (v: T) => Prisma.Sql) => {
    if (valor !== null && valor !== undefined) condiciones.push(en(valor));
  };
  si(filtros.tipo, (v) => Prisma.sql`u.tipo = ${v}::"TipoUnidad"`);
  si(filtros.ciudad, (v) =>
    sePuedeBuscar(v)
      ? Prisma.sql`${claveDeCiudadSql(Prisma.sql`i.ciudad`)} = ${claveDeCiudadSql(Prisma.sql`${v}::text`)}`
      : Prisma.sql`false`,
  );
  if (filtros.zonas?.length) condiciones.push(condicionDeZonas(filtros.zonas));
  si(
    filtros.maximo_centavos,
    (v) => Prisma.sql`${TOTAL_AL_MES_SQL} <= ${BigInt(v)}::bigint`,
  );
  si(
    filtros.mascotas,
    (v) => Prisma.sql`(${ES_PARA_VIVIR} AND u.acepta_mascotas = ${v}::boolean)`,
  );
  si(
    filtros.amoblado,
    (v) => Prisma.sql`(${ES_PARA_VIVIR} AND u.amoblado = ${v}::boolean)`,
  );
  si(
    filtros.parqueadero,
    (v) =>
      Prisma.sql`(${NO_ES_PARQUEADERO} AND (u.parqueadero <> 'NO_TIENE') = ${v}::boolean)`,
  );
  si(
    filtros.sin_codeudor,
    (v) => Prisma.sql`(u.respaldo_pedido <> 'CODEUDOR') = ${v}::boolean`,
  );
  si(filtros.ascensor, (v) => Prisma.sql`u.ascensor = ${v}::boolean`);
  si(
    filtros.con_historia,
    (v) => Prisma.sql`${conHistoriaSql(Prisma.sql`u.id`)} = ${v}::boolean`,
  );
  si(
    filtros.habitaciones_minimas,
    (v) =>
      Prisma.sql`(${ES_PARA_VIVIR} AND u.numero_habitaciones >= ${v}::int)`,
  );
  return condiciones.length > 0
    ? Prisma.join(condiciones, ' AND ')
    : Prisma.sql`true`;
}

/** ¿Este anuncio sale ahora mismo al buscar con estos filtros? Con las mismas condiciones de la búsqueda. */
export async function saleAlBuscar(
  db: Lector,
  anuncioId: string,
  filtros: FiltrosPortal,
  ahora: Date = new Date(),
): Promise<boolean> {
  const [{ sale }] = await db.$queryRaw<{ sale: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM ${TABLAS_DEL_ANUNCIO}
      WHERE a.id = ${anuncioId}::uuid
        AND ${seVeSql(ahora)}
        AND ${condicionesDeFiltros(filtros)}) AS sale`;
  return sale;
}
