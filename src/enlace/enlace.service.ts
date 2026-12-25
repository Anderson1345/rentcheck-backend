import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EstadoPago, Prisma, PropositoEnlace } from '@prisma/client';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { diaDeHecho } from '../hecho/hecho.tipos';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { impedimentoParaResponder } from '../pago/desacuerdo/responder-pago';
import { PrismaService } from '../prisma/prisma.service';
import { ReciboService } from '../recibo/recibo.service';
import { urlBasePublica } from '../recibo/recibo.util';
import { generarCodigoDeEnlace, huellaDeCodigo } from './codigo-enlace';
import { EnlaceCreadoDto, EnlaceDto, EstadoEnlace } from './enlace.dto';

const DURACION_MS = 7 * 24 * 60 * 60 * 1000;
const MAXIMO_VIGENTES = 20;
export const MAXIMO_LISTADOS = 200;

const SELECT_ENLACE = {
  id: true,
  proposito: true,
  creado_en: true,
  vence_en: true,
  anulado_en: true,
  respondido_en: true,
  respuesta: true,
  contrato: {
    select: {
      id: true,
      inquilino_nombre: true,
      unidad: { select: { nombre: true } },
    },
  },
  pago: {
    select: { id: true, monto_centavos: true, periodo: true, concepto: true },
  },
} as const satisfies Prisma.EnlacePrivadoSelect;

type EnlaceLeido = Prisma.EnlacePrivadoGetPayload<{
  select: typeof SELECT_ENLACE;
}>;

function condicionDe(
  estado: EstadoEnlace,
  ahora: Date,
): Prisma.EnlacePrivadoWhereInput {
  switch (estado) {
    case EstadoEnlace.ANULADO:
      return { anulado_en: { not: null } };
    case EstadoEnlace.RESPONDIDO:
      return { anulado_en: null, respondido_en: { not: null } };
    case EstadoEnlace.VENCIDO:
      return {
        anulado_en: null,
        respondido_en: null,
        vence_en: { lte: ahora },
      };
    case EstadoEnlace.VIGENTE:
      return { anulado_en: null, respondido_en: null, vence_en: { gt: ahora } };
  }
}

function estadoDe(enlace: EnlaceLeido, ahora: Date): EstadoEnlace {
  if (enlace.anulado_en) return EstadoEnlace.ANULADO;
  if (enlace.respondido_en) return EstadoEnlace.RESPONDIDO;
  return enlace.vence_en > ahora ? EstadoEnlace.VIGENTE : EstadoEnlace.VENCIDO;
}

function aRespuesta(enlace: EnlaceLeido, ahora: Date): EnlaceDto {
  const { contrato, ...resto } = enlace;
  return {
    ...resto,
    estado: estadoDe(enlace, ahora),
    contrato: {
      id: contrato.id,
      inquilino_nombre: contrato.inquilino_nombre,
      unidad_nombre: contrato.unidad.nombre,
    },
  };
}

/**
 * Los enlaces privados del lado del arrendador (BK1 F4). Solo él los crea y solo para que responda el inquilino: al
 * revés, el inquilino podría abrir su propio enlace y aprobarse un pago.
 */
@Injectable()
export class EnlaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recibos: ReciboService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  /** Con la misma `Idempotency-Key` devuelve el que ya existe, sin su dirección: el código no se guarda. */
  crear(
    pagoId: string,
    arrendadorId: string,
    proposito: PropositoEnlace,
    clave?: string,
  ): Promise<{ valor: EnlaceCreadoDto; repetido: boolean }> {
    return this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId,
            endpoint: 'POST /pagos/:id/enlaces',
            clave,
            huella: calcularHuellaDeCuerpo({ pagoId, proposito }),
          }
        : undefined,
      {
        repetir: async (id) => ({
          ...aRespuesta(
            await this.prisma.enlacePrivado.findUniqueOrThrow({
              where: { id },
              select: SELECT_ENLACE,
            }),
            new Date(),
          ),
          url: null,
        }),
        crear: (alCrear) =>
          this.crearNuevo(pagoId, arrendadorId, proposito, alCrear),
      },
    );
  }

  private async crearNuevo(
    pagoId: string,
    arrendadorId: string,
    proposito: PropositoEnlace,
    alCrear: AlCrear,
  ): Promise<EnlaceCreadoDto> {
    const pago = await this.prisma.pago.findFirst({
      where: { id: pagoId, arrendador_id: arrendadorId },
      select: { contrato_id: true, estado: true },
    });
    if (!pago) {
      throw new NotFoundException(
        'Pago no encontrado o no pertenece al arrendador autenticado.',
      );
    }
    // Abrir la página no escribe nada, tampoco un recibo que falte: se emite ahora.
    if (pago.estado === EstadoPago.APROBADO) {
      await this.recibos.generarSinPropagarErrores(pagoId);
    }
    const codigo = generarCodigoDeEnlace();
    const ahora = new Date();
    const enlace = await this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, pago.contrato_id);
        await this.exigirPagoPosible(tx, pagoId, proposito);
        const vigentes = await tx.enlacePrivado.count({
          where: {
            contrato_id: pago.contrato_id,
            ...condicionDe(EstadoEnlace.VIGENTE, ahora),
          },
        });
        if (vigentes >= MAXIMO_VIGENTES) {
          throw new ConflictException({
            codigo: 'DEMASIADOS_ENLACES',
            mensaje: `Este contrato ya tiene ${MAXIMO_VIGENTES} enlaces vigentes. Anula alguno para crear otro.`,
          });
        }
        const creado = await tx.enlacePrivado.create({
          data: {
            contrato_id: pago.contrato_id,
            pago_id: pagoId,
            proposito,
            codigo_hash: huellaDeCodigo(codigo)!,
            creado_por: arrendadorId,
            creado_en: ahora,
            vence_en: new Date(ahora.getTime() + DURACION_MS),
          },
          select: SELECT_ENLACE,
        });
        await alCrear(tx, creado.id);
        await registrarHecho(tx, {
          tipo: 'ENLACE_CREADO',
          contrato_id: pago.contrato_id,
          pago_id: pagoId,
          quien: elArrendador(arrendadorId),
          antes: null,
          despues: {
            proposito,
            vence: diaDeHecho(hoyEnBogota(creado.vence_en)),
          },
        });
        return creado;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return {
      ...aRespuesta(enlace, ahora),
      url: `${urlBasePublica()}/e/${codigo}`,
    };
  }

  private async exigirPagoPosible(
    tx: Prisma.TransactionClient,
    pagoId: string,
    proposito: PropositoEnlace,
  ): Promise<void> {
    const pago = await tx.pago.findUniqueOrThrow({
      where: { id: pagoId },
      select: {
        estado: true,
        registrado_por: true,
        respuesta_inquilino: true,
        respondido_medio: true,
      },
    });
    if (pago.estado !== EstadoPago.APROBADO) {
      throw new ConflictException({
        codigo: 'PAGO_NO_APROBADO',
        mensaje: 'Solo los pagos aprobados tienen recibo.',
      });
    }
    const impedimento =
      proposito === PropositoEnlace.RESPONDER_PAGO
        ? impedimentoParaResponder(pago, 'ENLACE')
        : null;
    if (impedimento) {
      throw impedimento;
    }
  }

  async listar(
    arrendadorId: string,
    estado?: EstadoEnlace,
  ): Promise<EnlaceDto[]> {
    const ahora = new Date();
    const enlaces = await this.prisma.enlacePrivado.findMany({
      where: {
        contrato: { arrendador_id: arrendadorId },
        ...(estado ? condicionDe(estado, ahora) : {}),
      },
      orderBy: [{ creado_en: 'desc' }, { id: 'asc' }],
      take: MAXIMO_LISTADOS,
      select: SELECT_ENLACE,
    });
    return enlaces.map((enlace) => aRespuesta(enlace, ahora));
  }

  /** Repetirlo no cambia nada: responde el enlace anulado. */
  async anular(id: string, arrendadorId: string): Promise<EnlaceDto> {
    const enlace = await this.prisma.$transaction(async (tx) => {
      const previo = await tx.enlacePrivado.findFirst({
        where: { id, contrato: { arrendador_id: arrendadorId } },
        select: { contrato_id: true, pago_id: true, proposito: true },
      });
      if (!previo) {
        throw new NotFoundException('Enlace no encontrado.');
      }
      await bloquearContrato(tx, previo.contrato_id);
      const { count } = await tx.enlacePrivado.updateMany({
        where: { id, anulado_en: null },
        data: { anulado_en: new Date() },
      });
      if (count === 1) {
        await registrarHecho(tx, {
          tipo: 'ENLACE_ANULADO',
          contrato_id: previo.contrato_id,
          pago_id: previo.pago_id ?? undefined,
          quien: elArrendador(arrendadorId),
          antes: { proposito: previo.proposito },
          despues: null,
        });
      }
      return tx.enlacePrivado.findUniqueOrThrow({
        where: { id },
        select: SELECT_ENLACE,
      });
    });
    return aRespuesta(enlace, new Date());
  }
}
