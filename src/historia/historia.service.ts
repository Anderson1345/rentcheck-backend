import { BadRequestException, Injectable } from '@nestjs/common';
import { EstadoContrato, Prisma, RolSolicitante } from '@prisma/client';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { sePagoATiempo } from '../common/puntualidad.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import { LIMITE_HECHOS_POR_DEFECTO } from '../hecho/dto/hechos.dto';
import { VISIBLE_PARA_INQUILINO } from '../hecho/hecho.tipos';
import { PrismaService } from '../prisma/prisma.service';
import type { Quien } from '../servicio/factura-servicio.service';
import { agruparPagosATiempo, type MesPagado } from './agrupar.util';
import {
  EntradaHistoriaDto,
  HistoriaQueryDto,
  PaginaHistoriaDto,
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
  documento_emitido: { select: { pago_id: true } },
  incremento_id: true,
  prorroga_id: true,
  antes: true,
  despues: true,
} as const satisfies Prisma.HechoSelect;

const SELECT_CONTRATO = {
  ...SELECT_PARA_ESTADO_CUENTA,
  ...SELECT_PARA_RECONSTRUIR,
  unidad_id: true,
  inquilino_id: true,
} as const satisfies Prisma.ContratoSelect;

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
    { grupo, cursor, limite }: HistoriaQueryDto,
  ): Promise<PaginaHistoriaDto> {
    const desde = cursor === undefined ? null : leerCursor(cursor);
    if (cursor !== undefined && !desde) throw cursorMalo();
    const todas = await this.completa(quien, contratoId, grupo);
    const cuantas = limite ?? LIMITE_HECHOS_POR_DEFECTO;
    let inicio = 0;
    if (desde) {
      const ultima = todas.findIndex((e) => e.id === desde.id);
      const siguiente = todas.findIndex((e) => e.orden < desde.orden);
      inicio =
        ultima >= 0 ? ultima + 1 : siguiente >= 0 ? siguiente : todas.length;
    }
    const pagina = todas.slice(inicio, inicio + cuantas);
    const final = pagina.at(-1);
    return {
      items: pagina.map(vista),
      siguiente_cursor:
        final && inicio + cuantas < todas.length ? escribirCursor(final) : null,
    };
  }

  /** De lo más nuevo a lo más viejo, ya sin lo que solo es de la otra parte. */
  async completa(
    { rol, id }: Quien,
    contratoId: string,
    grupo?: GrupoHistoria,
  ): Promise<Entrada[]> {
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
    const deHechos = hechos.map((h): Entrada => {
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
        texto: textoDeHecho(h.tipo, antes, despues),
        pago_id: h.pago_id ?? h.documento_emitido?.pago_id ?? null,
        solicitud_id: h.solicitud_id,
        antes,
        despues,
        agrupados: null,
        orden: h.ocurrido_en.getTime(),
        secuencia: h.secuencia,
      };
    });
    const entradas = [
      ...deHechos,
      ...reconstruir(contrato, await this.arreglos(contrato), hechos),
    ].filter(
      ({ tipo }) =>
        !esInquilino || tipo === PAGOS_A_TIEMPO || VISIBLE_PARA_INQUILINO[tipo],
    );
    return agruparPagosATiempo(entradas, this.meses(contrato))
      .filter((e) => !grupo || e.grupo === grupo)
      .sort(porFecha);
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
      where: { ...lugar, hechos: { none: { tipo: 'ARREGLO_PEDIDO' } } },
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

function leerCursor(cursor: string): { orden: number; id: string } | null {
  const partes = /^(\d{1,15})\|([\w:-]{1,100})$/.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  );
  return partes && { orden: Number(partes[1]), id: partes[2] };
}
