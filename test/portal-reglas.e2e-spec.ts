import { Prisma, TipoUnidad, UsoPermitido } from '@prisma/client';
import {
  armarAnuncioPublico,
  type FilaAnuncioPublico,
  SELECT_ANUNCIO_PUBLICO,
} from '../src/anuncio/anuncio-publico';
import { lugarPublico } from '../src/anuncio/texto-con-datos';
import type { FiltrosPortal } from '../src/anuncio/tipos';
import { totalAlMes } from '../src/anuncio/total-al-mes';
import { visibilidadDe } from '../src/anuncio/visibilidad';
import { sumarDiasUTC } from '../src/common/fechas-contrato.util';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';
import { buscarIds } from '../src/portal/buscar';
import {
  condicionesDeFiltros,
  saleAlBuscar,
  seVeSql,
  TABLAS_DEL_ANUNCIO,
  tieneHistoria,
  TOTAL_AL_MES_SQL,
} from '../src/portal/busqueda-sql';
import {
  claveDeCiudad,
  claveDeCiudadSql,
  claveDeLugar,
  claveDeLugarSql,
  LOCALIDADES_DE_BOGOTA,
} from '../src/portal/lugares';
import { PrismaService } from '../src/prisma/prisma.service';
import { limpiarBd } from './helpers/limpiar-bd';
import { azarDe, LUGARES, sembrarAnuncios } from './portal-busqueda.datos';

const SELECT = { id: true, ...SELECT_ANUNCIO_PUBLICO } as const;
type Fila = FilaAnuncioPublico & { id: string };

/** Las reglas del portal están en TypeScript y se repiten en SQL: tienen que decir lo mismo. */
describe('Las reglas en SQL contra las de TypeScript (BK3 H4)', () => {
  const prisma = new PrismaService();
  const ahora = new Date();
  let filas: Fila[];
  let conHistoria: Set<string>;

  beforeAll(async () => {
    await prisma.$connect();
    await limpiarBd(prisma);
    const { id } = await prisma.arrendador.create({
      data: {
        nombre: 'Rosalba Quintanilla',
        correo: 'reglas@correo.com',
        telefono: '3001112233',
        contrasena_hash: 'x',
      },
    });
    for (const [semilla, rareza] of [
      [11, 1],
      [12, 0.5],
      [13, 0.25],
    ]) {
      await sembrarAnuncios(prisma, {
        cantidad: 300,
        arrendadorId: id,
        ahora,
        rareza,
        semilla,
      });
    }
    filas = await prisma.anuncio.findMany({ select: SELECT });
    const unidades = await prisma.unidad.findMany({
      select: {
        id: true,
        contratos: { select: { estado: true } },
        solicitudes_mantenimiento: { select: { estado: true } },
      },
    });
    conHistoria = new Set(
      unidades
        .filter(
          (u) =>
            u.contratos.some(({ estado }) =>
              ['VENCIDO', 'TERMINADO_ANTICIPADAMENTE'].includes(estado),
            ) ||
            u.solicitudes_mantenimiento.some(
              ({ estado }) => estado === 'RESUELTO',
            ),
        )
        .map(({ id: unidad }) => unidad),
    );
  }, 60_000);
  afterAll(async () => {
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  const seVe = (fila: Fila) => visibilidadDe(fila, ahora).se_ve;

  /** Donde las dos versiones no dicen lo mismo. */
  async function diferencias(lista: Fila[]) {
    const enSql = await prisma.$queryRaw<
      { id: string; se_ve: boolean | null; total: bigint }[]
    >`SELECT a.id, ${seVeSql(ahora)} AS se_ve, ${TOTAL_AL_MES_SQL} AS total
      FROM ${TABLAS_DEL_ANUNCIO}`;
    const deSql = new Map(enSql.map((f) => [f.id, f]));
    return lista.flatMap((fila) => {
      const sql = deSql.get(fila.id);
      const ts = {
        ...visibilidadDe(fila, ahora),
        total: totalAlMes(fila.unidad).total_centavos,
      };
      return sql?.se_ve === ts.se_ve && Number(sql.total) === ts.total
        ? []
        : [{ sql, ts, unidad: fila.unidad }];
    });
  }

  it('se ve, y cuánto vale al mes: igual en los 900', async () => {
    expect(filas).toHaveLength(900);
    expect(await diferencias(filas)).toEqual([]);

    // Que la muestra sirva: de todo un poco, y algún total de más de 32 bits.
    const vistas = filas.map((f) => visibilidadDe(f, ahora));
    expect(vistas.filter((v) => v.se_ve).length).toBeGreaterThan(200);
    for (const razon of [
      'FICHA_INCOMPLETA',
      'SIN_FOTOS_PARA_MOSTRAR',
      'UNIDAD_OCUPADA',
    ]) {
      const solo = vistas.filter(
        ({ situacion, no_se_ve_por }) =>
          situacion === 'VISIBLE' && String(no_se_ve_por) === razon,
      );
      expect([razon, solo.length > 10]).toEqual([razon, true]);
    }
    expect(
      Math.max(...filas.map((f) => totalAlMes(f.unidad).total_centavos)),
    ).toBeGreaterThan(2 ** 31);
  });

  /** Lo mismo que piden los filtros, pero mirando el cuerpo público que ve la persona. */
  function cumple(fila: Fila, f: FiltrosPortal): boolean {
    const b = armarAnuncioPublico(fila, () => null, { ahora });
    const igual = (pedido: boolean | null | undefined, dato: boolean | null) =>
      pedido === undefined || pedido === null || dato === pedido;
    const { ciudad } = fila.unidad.inmueble;
    return (
      (!f.tipo || b.tipo === f.tipo) &&
      (!f.ciudad ||
        (lugarPublico(ciudad) !== null &&
          claveDeCiudad(ciudad) === claveDeCiudad(f.ciudad))) &&
      (!f.zonas?.length ||
        [b.barrio, b.localidad].some(
          (lugar) =>
            lugar !== null &&
            f.zonas?.map(claveDeLugar).includes(claveDeLugar(lugar)),
        )) &&
      (!f.maximo_centavos || b.al_mes.total_centavos <= f.maximo_centavos) &&
      igual(f.mascotas, b.acepta_mascotas) &&
      igual(f.amoblado, b.amoblado) &&
      igual(f.parqueadero, b.parqueadero && b.parqueadero !== 'NO_TIENE') &&
      igual(
        f.sin_codeudor,
        b.respaldo_pedido && b.respaldo_pedido !== 'CODEUDOR',
      ) &&
      igual(f.ascensor, b.ascensor) &&
      igual(f.con_historia, conHistoria.has(fila.unidad.id)) &&
      (!f.habitaciones_minimas ||
        (b.numero_habitaciones ?? -1) >= f.habitaciones_minimas)
    );
  }

  const buscar = async (filtros: FiltrosPortal) =>
    (
      await buscarIds(
        prisma,
        { filtros, orden: 'NUEVOS', limite: 1_000 },
        ahora,
      )
    ).ids.sort();
  const esperados = (filtros: FiltrosPortal) =>
    filas
      .filter((fila) => seVe(fila) && cumple(fila, filtros))
      .map(({ id }) => id)
      .sort();

  it.each<FiltrosPortal>([
    {},
    { tipo: 'APARTAMENTO' },
    { tipo: 'PARQUEADERO' },
    { ciudad: 'BOGOTA' },
    { ciudad: 'bogotá d.c.' },
    { ciudad: 'medellin' },
    { zonas: ['súba'] },
    { zonas: ['niza', 'el poblado'] },
    { zonas: ['colina campestre'] },
    { zonas: ['100%_real'] },
    { maximo_centavos: 100_000_000 },
    { maximo_centavos: 5_000_000_000 },
    { mascotas: true },
    { mascotas: false },
    { amoblado: true },
    { amoblado: false },
    { parqueadero: true },
    { parqueadero: false },
    { sin_codeudor: true },
    { sin_codeudor: false },
    { ascensor: true },
    { ascensor: false },
    { con_historia: true },
    { con_historia: false },
    { habitaciones_minimas: 1 },
    { habitaciones_minimas: 3 },
  ])('con %j salen los mismos', async (filtros) => {
    const debe = esperados(filtros);
    expect(debe.length).toBeGreaterThan(0);
    expect(await buscar(filtros)).toEqual(debe);
  });

  it('con filtros revueltos, también; y «Avísame» contesta lo mismo por cada anuncio', async () => {
    const azar = azarDe(99);
    const o = <T>(valor: T) => (azar.pasa(0.7) ? null : valor);
    let conAlgo = 0;
    for (let i = 0; i < 80; i += 1) {
      const lugar = azar.uno(LUGARES);
      const filtros: FiltrosPortal = {
        tipo: o(azar.uno(['APARTAMENTO', 'CASA', 'HABITACION'] as const)),
        ciudad: o(lugar[0]),
        zonas: azar.pasa(0.3) ? [lugar[2] ?? 'Suba', 'Cedritos'] : undefined,
        maximo_centavos: o(azar.entero(50, 400) * 1_000_000),
        mascotas: o(azar.pasa(0.5)),
        amoblado: o(azar.pasa(0.5)),
        parqueadero: o(azar.pasa(0.5)),
        sin_codeudor: o(azar.pasa(0.5)),
        ascensor: o(azar.pasa(0.5)),
        con_historia: o(azar.pasa(0.5)),
        habitaciones_minimas: o(azar.entero(1, 3)),
      };
      const debe = esperados(filtros);
      if (debe.length > 0) conAlgo += 1;
      expect([filtros, await buscar(filtros)]).toEqual([filtros, debe]);
      const { id } = azar.uno(filas);
      expect([filtros, await saleAlBuscar(prisma, id, filtros, ahora)]).toEqual(
        [filtros, debe.includes(id)],
      );
    }
    expect(conAlgo).toBeGreaterThan(20);
  });

  it('los comodines que alguien escriba son letras', async () => {
    for (const zona of ['%', '_', 'niz_', '%a%', "' OR true --", '\\']) {
      expect(await buscar({ zonas: [zona] })).toEqual([]);
      expect(await buscar({ ciudad: zona })).toEqual([]);
    }
  });

  it('un lugar que no se muestra no se puede encontrar buscándolo', async () => {
    const escondidos = filas.filter(
      ({ unidad }) => unidad.inmueble.barrio === 'Calle 5 # 3-21',
    );
    expect(escondidos.filter(seVe).length).toBeGreaterThan(0);
    expect(await buscar({ zonas: ['Calle 5 # 3-21'] })).toEqual([]);
    expect(await buscar({ ciudad: 'Escribe al 3001234567' })).toEqual([]);
    // Junto a una zona que sí es, solo cuenta la que es.
    expect(await buscar({ zonas: ['calle 5 # 3-21', 'Suba'] })).toEqual(
      esperados({ zonas: ['Suba'] }),
    );
  });

  it('«con historia» de un lugar es la misma del filtro', async () => {
    for (const { unidad } of filas.slice(0, 40)) {
      expect(await tieneHistoria(prisma, unidad.id)).toBe(
        conHistoria.has(unidad.id),
      );
    }
  });

  it('la clave de un lugar es la misma en SQL y en TypeScript', async () => {
    const textos = [
      ...LOCALIDADES_DE_BOGOTA,
      ...LUGARES.flat().filter((texto) => texto !== null),
      'Bogotá'.normalize('NFD'),
      'BOGOTÁ DC',
      'Bogotá d. c.',
      'Bogotá D.C. Norte',
      '  Ñuñoa\tdel\u00a0Sur ',
      'Güicán',
      '%_\\\'"',
    ];
    const enSql = await prisma.$queryRaw<{ lugar: string; ciudad: string }[]>`
      SELECT ${claveDeLugarSql(Prisma.sql`t`)} AS lugar,
             ${claveDeCiudadSql(Prisma.sql`t`)} AS ciudad
      FROM unnest(${textos}::text[]) WITH ORDINALITY AS x(t, n) ORDER BY n`;
    expect(enSql).toEqual(
      textos.map((t) => ({ lugar: claveDeLugar(t), ciudad: claveDeCiudad(t) })),
    );
    expect(new Set(LOCALIDADES_DE_BOGOTA.map(claveDeLugar)).size).toBe(20);
    expect(claveDeCiudad('Bogotá, D. C.')).toBe('bogota');
  });

  it('cada dato que falte, en cada tipo de lugar y uso, esconde el anuncio en los mismos casos', async () => {
    const { arrendador_id } = await prisma.anuncio.findFirstOrThrow();
    const datos = [
      'metros_cuadrados',
      'numero_habitaciones',
      'numero_banos',
      'ocupantes_maximos',
      'acepta_mascotas',
      'piso',
      'amoblado',
      'ascensor',
      'parqueadero',
      'administracion',
      'administracion_centavos',
      'servicios_incluidos',
      'servicios_estimado_centavos',
      'respaldo_pedido',
      'disponible_desde',
    ];
    const casos = Object.values(TipoUnidad).flatMap((tipo) =>
      Object.values(UsoPermitido).flatMap((uso_permitido) =>
        datos.map((dato) => ({ tipo, uso_permitido, dato })),
      ),
    );
    const codigos = await sembrarAnuncios(prisma, {
      cantidad: casos.length,
      arrendadorId: arrendador_id,
      ahora,
      rareza: 0,
      semilla: 14,
    });
    await Promise.all(
      casos.map(({ dato, ...lugar }, i) =>
        prisma.unidad.updateMany({
          where: { anuncios: { some: { codigo: codigos[i] } } },
          data: {
            ...lugar,
            administracion: 'APARTE',
            servicios_incluidos: false,
            [dato]: null,
          },
        }),
      ),
    );
    const suyas = await prisma.anuncio.findMany({
      where: { codigo: { in: codigos } },
      select: SELECT,
    });
    expect(suyas).toHaveLength(150);
    expect(await diferencias(suyas)).toEqual([]);
    expect(suyas.filter(seVe).length).toBeGreaterThan(20);
  });

  it('una terminación confirmada de noche termina ese día en Bogotá, aunque en UTC ya sea mañana', async () => {
    const { arrendador_id } = await prisma.anuncio.findFirstOrThrow();
    const { id: inquilino_id } = await prisma.inquilino.findFirstOrThrow();
    const codigos = await sembrarAnuncios(prisma, {
      cantidad: 2,
      arrendadorId: arrendador_id,
      ahora,
      rareza: 0,
      semilla: 15,
    });
    const hoy = hoyEnBogota(ahora);
    const hace = (dias: number, horas = 0) =>
      new Date(sumarDiasUTC(hoy, -dias).getTime() + horas * 60 * 60 * 1000);
    // Se fueron hace 10 días a las 10 de la noche. Una foto es de ese día y la otra, del siguiente.
    for (const [i, tomada_en] of [hace(10, 15), hace(9, 15)].entries()) {
      const { unidad_id } = await prisma.anuncio.findUniqueOrThrow({
        where: { codigo: codigos[i] },
      });
      await prisma.contrato.updateMany({
        where: { unidad_id },
        data: { estado: 'CANCELADO' },
      });
      await prisma.contrato.create({
        data: {
          arrendador_id,
          unidad_id,
          inquilino_id,
          inquilino_nombre: 'Hermenegildo Tibaduiza',
          inquilino_telefono: '3167778899',
          tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
          canon_centavos: 100_000_000,
          dia_pago: 5,
          forma_pago: 'Transferencia',
          datos_recaudo: 'Cuenta',
          fecha_inicio: hace(100),
          fecha_fin: hace(-100),
          estado: 'TERMINADO_ANTICIPADAMENTE',
          terminacionAnticipadaConfirmadaEn: hace(9, 3),
        },
      });
      await prisma.fotoUnidad.updateMany({
        where: { unidad_id },
        data: { tomada_en, mostrar_habitada_en: null },
      });
    }
    const suyas = await prisma.anuncio.findMany({
      where: { codigo: { in: codigos } },
      orderBy: { codigo: 'asc' },
      select: SELECT,
    });
    expect(suyas.map(seVe)).toEqual([false, true]);
    expect(await diferencias(suyas)).toEqual([]);
  });

  it('sin filtros no hay condiciones', () => {
    expect(condicionesDeFiltros({ zonas: [], tipo: null }).sql).toBe('true');
  });
});
