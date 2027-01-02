import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  Prisma,
  RolSolicitante,
  type TipoHecho,
} from '@prisma/client';
import { nombresDeQuienAyuda } from '../ayudante/lo-anoto';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { sePagoATiempo } from '../common/puntualidad.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import { LIMITE_HECHOS_POR_DEFECTO } from '../hecho/dto/hechos.dto';
import {
  SOLO_DE_QUIEN_LO_HIZO,
  VISIBLE_PARA_INQUILINO,
} from '../hecho/hecho.tipos';
import {
  contabanEn,
  type PagoDePrueba,
  SELECT_PAGOS_DE_PRUEBA,
} from '../pagos-en-linea/de-prueba';
import { PrismaService } from '../prisma/prisma.service';
import type { Quien } from '../servicio/factura-servicio.service';
import { agruparPagosATiempo, type MesPagado } from './agrupar.util';
import {
  EntradaHistoriaDto,
  HistoriaQueryDto,
  PaginaHistoriaDto,
  PaginaHistoriaUnidadDto,
} from './dto/historia.dto';
import { type Entrada, PAGOS_A_TIEMPO, porFecha } from './entrada';
import { GRUPO_DE_HECHO, type GrupoHistoria } from './grupos-historia';
import { reconstruir, SELECT_PARA_RECONSTRUIR } from './reconstruir.util';
import { textoDeHecho } from './textos-historia';

const SELECT_HECHO = {
  id: true,
  secuencia: true,
  tipo: true,
  actor: true,
  medio: true,
  ocurrido_en: true,
  pago_id: true,
  solicitud_id: true,
  documento_emitido_id: true,
  documento_emitido: {
    select: {
      pago_id: true,
      tipo: true,
      emitido_en: true,
      pago: { select: { es_de_prueba: true } },
    },
  },
  incremento_id: true,
  prorroga_id: true,
  antes: true,
  despues: true,
  ayudante_id: true,
} as const satisfies Prisma.HechoSelect;

const SELECT_CONTRATO = {
  ...SELECT_PARA_ESTADO_CUENTA,
  ...SELECT_PARA_RECONSTRUIR,
  unidad_id: true,
  inquilino_id: true,
} as const satisfies Prisma.ContratoSelect;

/** «Lo anotó Paola»; en lo demás, «Lo hizo Paola» (BK4 J3). */
const DE_ANOTAR = new Set<TipoHecho>(['PAGO_ANOTADO', 'ARREGLO_ANOTADO']);

const cursorMalo = () =>
  new BadRequestException({
    codigo: 'VALIDACION',
    mensaje: 'Los datos enviados no son válidos.',
    detalles: ['cursor no es válido'],
  });

/**
 * La historia de un arriendo (BK1 F11): los hechos y, de antes de que existieran, lo que hay en las tablas. Un arriendo
 * tiene a lo sumo unos cientos de entradas: se arma completa y se entrega por partes.
 */
@Injectable()
export class HistoriaService {
  constructor(private readonly prisma: PrismaService) {}

  async pagina(
    quien: Quien,
    contratoId: string,
    query: HistoriaQueryDto,
  ): Promise<PaginaHistoriaDto> {
    const desde = cursorDe(query);
    const { items, siguiente_cursor } = paginar(
      await this.completa(quien, contratoId, query.grupo),
      desde,
      query.limite,
    );
    return { items: items.map(vista), siguiente_cursor };
  }

  /** La de un lugar (BK2 G1): la de cada uno de sus arriendos y lo que cambió en su ficha. Solo de quien arrienda. */
  async paginaDeUnidad(
    arrendadorId: string,
    { inmuebleId, unidadId }: { inmuebleId: string; unidadId: string },
    query: HistoriaQueryDto,
  ): Promise<PaginaHistoriaUnidadDto> {
    const desde = cursorDe(query);
    const unidad = await this.prisma.unidad.findFirst({
      where: {
        id: unidadId,
        inmueble_id: inmuebleId,
        inmueble: { arrendador_id: arrendadorId },
      },
      select: { contratos: { select: { id: true } } },
    });
    if (!unidad) throw new NotFoundException('Unidad no encontrada');
    const quien = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    const entradas: (Entrada & { contrato_id: string | null })[] = [];
    // De a uno: cada historia ya hace sus propias lecturas.
    for (const { id } of unidad.contratos) {
      for (const e of await this.completa(quien, id, query.grupo)) {
        entradas.push({
          ...e,
          // Dos arriendos pueden tener meses a tiempo que terminan en el mismo mes.
          id: e.tipo === PAGOS_A_TIEMPO ? `${e.id}:${id}` : e.id,
          contrato_id: id,
        });
      }
    }
    const ficha = await this.prisma.hecho.findMany({
      where: {
        arrendador_id: arrendadorId,
        contrato_id: null,
        // Un gasto de la unidad (BK4 J2) no es de su historia: al anularlo o corregirlo seguiría aquí como se anotó.
        tipo: { notIn: ['GASTO_ANOTADO', 'GASTO_CORREGIDO', 'GASTO_ANULADO'] },
        despues: { path: ['unidad'], equals: unidadId },
      },
      select: SELECT_HECHO,
    });
    // La ficha no la cambia quien ayuda.
    for (const e of ficha.map((h) => deHecho(h, new Map(), []))) {
      if (!query.grupo || e.grupo === query.grupo) {
        entradas.push({ ...e, contrato_id: null });
      }
    }
    const { items, siguiente_cursor } = paginar(
      entradas.sort(porFecha),
      desde,
      query.limite,
    );
    return {
      items: items.map((e) => ({ ...vista(e), contrato_id: e.contrato_id })),
      siguiente_cursor,
    };
  }

  /** De lo más nuevo a lo más viejo, ya sin lo que solo es de la otra parte. */
  async completa(
    quien: Quien,
    contratoId: string,
    grupo?: GrupoHistoria,
  ): Promise<Entrada[]> {
    const { contrato, entradas } = await this.leer(quien, contratoId);
    return agruparPagosATiempo(entradas, this.meses(contrato))
      .filter((e) => !grupo || e.grupo === grupo)
      .sort(porFecha);
  }

  /** Lo mismo, sin juntar los meses pagados a tiempo: en el expediente cada pago va aparte (BK2 G6). */
  async sinAgrupar(quien: Quien, contratoId: string): Promise<Entrada[]> {
    return (await this.leer(quien, contratoId)).entradas.sort(porFecha);
  }

  private async leer({ rol, id }: Quien, contratoId: string) {
    const esInquilino = rol === RolSolicitante.INQUILINO;
    if (esInquilino) {
      await contratoVinculadoDelInquilino(this.prisma, id, contratoId, {
        id: true,
      });
    } else await exigirContratoDelArrendador(this.prisma, id, contratoId);

    const contrato = await this.prisma.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: SELECT_CONTRATO,
    });
    const hechos = await this.prisma.hecho.findMany({
      where: { contrato_id: contratoId },
      orderBy: { secuencia: 'asc' },
      select: SELECT_HECHO,
    });
    const nombres = await nombresDeQuienAyuda(
      this.prisma,
      hechos.map((h) => h.ayudante_id),
    );
    const dePrueba = await this.prisma.pago.findMany({
      where: { contrato_id: contratoId, es_de_prueba: true },
      select: SELECT_PAGOS_DE_PRUEBA.select,
    });
    const entradas = [
      ...hechos.map((h) => deHecho(h, nombres, dePrueba)),
      ...reconstruir(contrato, await this.arreglos(contrato), hechos),
    ].filter(
      ({ tipo, actor }) =>
        // Un expediente pedido o una opinión: solo lo ve quien lo hizo.
        (tipo === PAGOS_A_TIEMPO ||
          !SOLO_DE_QUIEN_LO_HIZO.includes(tipo) ||
          actor === rol) &&
        (!esInquilino ||
          tipo === PAGOS_A_TIEMPO ||
          VISIBLE_PARA_INQUILINO[tipo]),
    );
    return { contrato, entradas };
  }

  private meses(
    contrato: Prisma.ContratoGetPayload<{ select: typeof SELECT_CONTRATO }>,
  ): MesPagado[] {
    const aprobados = contrato.pagos.filter(
      (p) => p.estado === 'APROBADO' && p.concepto === 'CANON',
    );
    return periodosDelContrato(contrato).map((periodo) => {
      const delMes = contrato.pagos.filter(
        (p) =>
          p.concepto === 'CANON' &&
          p.periodo.getTime() === periodo.periodo.getTime(),
      );
      return {
        periodo: periodo.periodo,
        a_tiempo: sePagoATiempo(periodo, aprobados),
        total_centavos: periodo.monto_aprobado_centavos,
        // Todos, también los que no se aprobaron: si hubo alguno, el mes no se agrupa.
        pagos: delMes.map((p) => p.id),
      };
    });
  }

  /** Una solicitud de antes no guarda su contrato: es de este si se pidió después de que empezó y antes del siguiente. */
  private async arreglos(contrato: {
    id: string;
    unidad_id: string;
    inquilino_id: string;
    fecha_inicio: Date;
  }) {
    const lugar = {
      unidad_id: contrato.unidad_id,
      inquilino_id: contrato.inquilino_id,
    };
    const solicitudes = await this.prisma.solicitudMantenimiento.findMany({
      where: {
        ...lugar,
        hechos: {
          none: { tipo: { in: ['ARREGLO_PEDIDO', 'ARREGLO_ANOTADO'] } },
        },
      },
      select: { id: true, creado_en: true, estado: true, urgencia: true },
    });
    if (solicitudes.length === 0) return [];
    const contratos = await this.prisma.contrato.findMany({
      where: { ...lugar, estado: { not: EstadoContrato.CANCELADO } },
      orderBy: { fecha_inicio: 'desc' },
      select: { id: true, fecha_inicio: true },
    });
    return solicitudes.filter(
      ({ creado_en }) =>
        (contratos.find((c) => c.fecha_inicio <= creado_en) ?? contratos.at(0))
          ?.id === contrato.id,
    );
  }
}

type Hecho = Prisma.HechoGetPayload<{ select: typeof SELECT_HECHO }>;

/**
 * Lo que un hecho no alcanza a decir de sí mismo: que su documento, o un acuerdo que se cumplió, es de pagos de prueba
 * (BK4 J6). Los de un pago ya lo dicen solos.
 */
function loDePrueba(h: Hecho, dePrueba: PagoDePrueba[]): string {
  const documento = h.documento_emitido;
  if (h.tipo === 'RECIBO_EMITIDO' && documento?.pago?.es_de_prueba) {
    return ' Es de un pago de prueba: no entró plata.';
  }
  if (h.tipo === 'PAZ_Y_SALVO_EMITIDO' && documento) {
    return contabanEn(dePrueba, documento.emitido_en).length > 0
      ? ' Cuenta pagos de prueba, en los que no entró plata.'
      : '';
  }
  const seCumplio =
    h.tipo === 'ACUERDO_CAMBIO_ESTADO' &&
    (h.despues as { estado?: string } | null)?.estado === 'CUMPLIDO';
  return seCumplio &&
    contabanEn(dePrueba, h.ocurrido_en).some((p) => p.cuota_id !== null)
    ? ' Cuenta pagos de prueba, en los que no entró plata.'
    : '';
}

function deHecho(
  h: Hecho,
  nombres: Map<string, string>,
  dePrueba: PagoDePrueba[],
): Entrada {
  const nombre = h.ayudante_id && nombres.get(h.ayudante_id);
  const antes = h.antes as object | null;
  const despues = h.despues as object | null;
  return {
    id: h.id,
    tipo: h.tipo,
    grupo: GRUPO_DE_HECHO[h.tipo],
    reconstruido: false,
    dia: hoyEnBogota(h.ocurrido_en),
    ocurrido_en: h.ocurrido_en,
    actor: h.actor,
    medio: h.medio,
    texto: textoDeHecho(h.tipo, antes, despues) + loDePrueba(h, dePrueba),
    lo_hizo: nombre
      ? `${DE_ANOTAR.has(h.tipo) ? 'Lo anotó' : 'Lo hizo'} ${nombre}`
      : null,
    pago_id: h.pago_id ?? h.documento_emitido?.pago_id ?? null,
    solicitud_id: h.solicitud_id,
    antes,
    despues,
    agrupados: null,
    orden: h.ocurrido_en.getTime(),
    secuencia: h.secuencia,
  };
}

interface Marca {
  orden: number;
  id: string;
}

/** Lo que sigue después de `desde`, en una lista ya ordenada. */
function paginar<E extends Entrada>(
  todas: E[],
  desde: Marca | null,
  limite = LIMITE_HECHOS_POR_DEFECTO,
): { items: E[]; siguiente_cursor: string | null } {
  let inicio = 0;
  if (desde) {
    const ultima = todas.findIndex((e) => e.id === desde.id);
    const siguiente = todas.findIndex((e) => e.orden < desde.orden);
    inicio =
      ultima >= 0 ? ultima + 1 : siguiente >= 0 ? siguiente : todas.length;
  }
  const items = todas.slice(inicio, inicio + limite);
  const final = items.at(-1);
  return {
    items,
    siguiente_cursor:
      final && inicio + limite < todas.length ? escribirCursor(final) : null,
  };
}

function cursorDe({ cursor }: HistoriaQueryDto): Marca | null {
  if (cursor === undefined) return null;
  const marca = leerCursor(cursor);
  if (!marca) throw cursorMalo();
  return marca;
}

export function vista(entrada: Entrada): EntradaHistoriaDto {
  const { orden, secuencia, dia, agrupados, ...resto } = entrada;
  void orden;
  void secuencia;
  return {
    ...resto,
    dia: dia.toISOString().slice(0, 10),
    agrupados: agrupados && {
      ...agrupados,
      desde: agrupados.desde.toISOString().slice(0, 7),
      hasta: agrupados.hasta.toISOString().slice(0, 7),
    },
  };
}

function escribirCursor({ orden, id }: Entrada): string {
  return Buffer.from(`${orden}|${id}`, 'utf8').toString('base64url');
}

function leerCursor(cursor: string): Marca | null {
  const partes = /^(\d{1,15})\|([\w:-]{1,100})$/.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  );
  return partes && { orden: Number(partes[1]), id: partes[2] };
}
