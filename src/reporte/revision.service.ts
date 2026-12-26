import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoReporteAnuncio,
  MotivoCierreAnuncio,
  type Prisma,
  TipoAlerta,
} from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import { SELECT_ANUNCIO_PUBLICO } from '../anuncio/anuncio-publico';
import { bloquearAnuncio } from '../anuncio/bloquear-anuncio';
import { cerrarAnuncio } from '../anuncio/cerrar-anuncio';
import { CuerpoDelAnuncio } from '../anuncio/publico/cuerpo-del-anuncio.service';
import { situacionDe } from '../anuncio/visibilidad';
import {
  type ClienteDeTransaccion,
  registrarHecho,
  SISTEMA,
} from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ReportePorRevisar,
  ReporteResuelto,
  ReportesPorRevisar,
  ResolverReporteDto,
} from './dto/revision.dto';
import {
  cuentaParaOcultar,
  MOTIVOS_GRAVES,
  SELECT_QUIEN_REPORTO,
} from './ocultar';

/** Los revisados salen de la lista: para ver más basta con resolver estos. */
const MAXIMO_LISTADOS = 50;
const { CONFIRMADO, POR_REVISAR } = EstadoReporteAnuncio;

const SELECT_EN_REVISION = {
  id: true,
  arrendador_id: true,
  estado: true,
  confirmado_en: true,
  oculto_en: true,
  cerrado_en: true,
  unidad: { select: { nombre: true } },
} as const satisfies Prisma.AnuncioSelect;
type EnRevision = Prisma.AnuncioGetPayload<{
  select: typeof SELECT_EN_REVISION;
}>;

/** Lo que hace la persona que revisa los reportes (BK3 H3). */
@Injectable()
export class RevisionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cuerpos: CuerpoDelAnuncio,
  ) {}

  /** Primero los de anuncios ocultos y, en cada grupo, los más viejos. */
  async listar(
    estado: EstadoReporteAnuncio = POR_REVISAR,
  ): Promise<ReportesPorRevisar> {
    const ahora = new Date();
    const [total, filas] = await Promise.all([
      this.prisma.reporteAnuncio.count({ where: { estado } }),
      this.prisma.reporteAnuncio.findMany({
        where: { estado },
        orderBy: [
          { anuncio: { oculto_en: { sort: 'asc', nulls: 'last' } } },
          { creado_en: 'asc' },
        ],
        take: MAXIMO_LISTADOS,
        select: {
          id: true,
          motivo: true,
          texto: true,
          estado: true,
          nota: true,
          creado_en: true,
          revisado_en: true,
          conversacion_id: true,
          inquilino: { select: SELECT_QUIEN_REPORTO },
          anuncio: {
            select: {
              ...SELECT_ANUNCIO_PUBLICO,
              id: true,
              explicacion: true,
              _count: {
                select: { reportes: { where: { estado: POR_REVISAR } } },
              },
            },
          },
        },
      }),
    ]);
    // Varios reportes suelen ser del mismo anuncio: se arma una vez.
    const anuncios = [
      ...new Map(filas.map(({ anuncio }) => [anuncio.id, anuncio])).values(),
    ];
    const armados = await this.cuerpos.armar(anuncios, { ahora });
    const publicos = new Map(anuncios.map(({ id }, i) => [id, armados[i]]));
    return {
      total,
      reportes: filas.map(
        ({ inquilino, anuncio, conversacion_id, ...reporte }) =>
          ({
            ...reporte,
            grave: MOTIVOS_GRAVES.includes(reporte.motivo),
            con_conversacion: conversacion_id !== null,
            cuenta: {
              correo_comprobado: inquilino.correo_verificado_en !== null,
              descartados: inquilino._count.reportes_anuncio,
              cuenta_para_ocultar: cuentaParaOcultar(inquilino),
            },
            anuncio: {
              id: anuncio.id,
              codigo: anuncio.codigo,
              situacion: situacionDe(anuncio, ahora),
              oculto_en: anuncio.oculto_en,
              explicacion: anuncio.explicacion,
              por_revisar: anuncio._count.reportes,
              publico: publicos.get(anuncio.id)!,
            },
          }) satisfies ReportePorRevisar,
      ),
    };
  }

  /**
   * - CONFIRMADO cierra el anuncio. Ya no queda nada por decidir: los demás pendientes quedan confirmados también.
   * - DESCARTADO, en un anuncio oculto y con un motivo grave (o si ya no queda ninguno grave), lo devuelve. Es una sola
   *   respuesta para todos los graves pendientes; si no, el siguiente reporte lo ocultaría otra vez. Las otras quejas
   *   siguen esperando.
   * - DESCARTADO, en lo demás, solo cierra ese reporte: quien publicó no sabía de él y no se le dice.
   */
  async resolver(
    id: string,
    { resultado, nota }: ResolverReporteDto,
  ): Promise<ReporteResuelto> {
    const reporte = await this.prisma.reporteAnuncio.findUnique({
      where: { id },
      select: { anuncio_id: true },
    });
    if (!reporte) throw new NotFoundException('Reporte no encontrado');
    const anuncioId = reporte.anuncio_id;
    return this.prisma.$transaction(async (tx) => {
      await bloquearAnuncio(tx, anuncioId);
      const resuelto = { estado: resultado, revisado_en: new Date() };
      const [este] = await tx.reporteAnuncio.updateManyAndReturn({
        where: { id, estado: POR_REVISAR },
        data: { ...resuelto, nota },
        select: { motivo: true },
      });
      if (!este) {
        throw new ConflictException({
          codigo: 'REPORTE_YA_REVISADO',
          mensaje: 'Este reporte ya se revisó.',
        });
      }
      const leer = () =>
        tx.anuncio.findUniqueOrThrow({
          where: { id: anuncioId },
          select: SELECT_EN_REVISION,
        });
      const anuncio = await leer();
      const confirmado = resultado === CONFIRMADO;
      const devuelve =
        !confirmado &&
        anuncio.oculto_en !== null &&
        (MOTIVOS_GRAVES.includes(este.motivo) ||
          (await this.sinGraves(tx, anuncioId)));
      let otros = 0;
      if (confirmado || devuelve) {
        ({ count: otros } = await tx.reporteAnuncio.updateMany({
          where: {
            anuncio_id: anuncioId,
            estado: POR_REVISAR,
            ...(devuelve ? { motivo: { in: [...MOTIVOS_GRAVES] } } : {}),
          },
          data: resuelto,
        }));
        await this.aplicar(tx, anuncio, confirmado);
      }
      return {
        estado: resultado,
        reportes_resueltos: 1 + otros,
        anuncio: {
          id: anuncioId,
          situacion: situacionDe(await leer(), new Date()),
        },
      };
    });
  }

  /** Quien reportó puede cambiar el motivo: sin graves pendientes, nada más lo sacaría de revisión. */
  private async sinGraves(
    tx: ClienteDeTransaccion,
    anuncioId: string,
  ): Promise<boolean> {
    const graves = await tx.reporteAnuncio.count({
      where: {
        anuncio_id: anuncioId,
        estado: POR_REVISAR,
        motivo: { in: [...MOTIVOS_GRAVES] },
      },
    });
    return graves === 0;
  }

  /** Lo que le pasa al anuncio, con su fila bloqueada. */
  private async aplicar(
    tx: ClienteDeTransaccion,
    { id, arrendador_id, unidad, oculto_en, cerrado_en }: EnRevision,
    confirmado: boolean,
  ): Promise<void> {
    if (!confirmado) {
      await tx.anuncio.updateMany({
        where: { id, oculto_en: { not: null } },
        data: { oculto_en: null },
      });
    }
    let mensaje: string;
    if (cerrado_en !== null) {
      // Lo quitó quien lo publicó. Solo espera respuesta si estaba en revisión: por eso no podía publicar otro.
      if (oculto_en === null) return;
      mensaje = `Ya terminamos de revisar el anuncio de «${unidad.nombre}» que quitaste. Puedes publicar el lugar otra vez.`;
    } else {
      await registrarHecho(tx, {
        tipo: 'ANUNCIO_REVISADO',
        contrato_id: null,
        arrendador_id,
        unidad_id: null,
        quien: SISTEMA,
        antes: null,
        despues: {
          anuncio: id,
          resultado: confirmado ? 'SE_CIERRA' : 'VUELVE',
        },
      });
      if (confirmado) {
        await cerrarAnuncio(tx, id, {
          motivo: MotivoCierreAnuncio.REPORTES,
          quien: SISTEMA,
        });
      }
      mensaje = confirmado
        ? `Revisamos tu anuncio de «${unidad.nombre}» y lo cerramos por los reportes que recibimos.`
        : `Ya revisamos tu anuncio de «${unidad.nombre}» y sale de revisión.`;
    }
    await crearAlerta(tx, {
      arrendador_id,
      anuncio_id: id,
      tipo: TipoAlerta.ANUNCIO_REVISADO,
      mensaje,
    });
  }
}
