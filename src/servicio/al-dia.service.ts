import { Injectable, NotFoundException } from '@nestjs/common';
import {
  ModoServicio,
  Prisma,
  RolSolicitante,
  TipoServicio,
} from '@prisma/client';
import { abonadoPorAcuerdos } from '../common/acuerdo-cuenta.util';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import type { ClienteDeTransaccion } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import {
  arriendoAlDia,
  filaEnMes,
  menosResuelto,
  estadoDeFactura,
  estadoDeParteAlDia,
  SERVICIOS,
  textoDelMes,
} from './al-dia.util';
import { AlDiaDto, ServicioAlDiaDto } from './dto/servicio.dto';
import {
  FacturaLeida,
  FacturaServicioService,
  Quien,
  SELECT_FACTURA,
} from './factura-servicio.service';
import { mesDelContrato } from './mes-del-contrato';
import { SELECT_SERVICIO } from './servicio-unidad.service';

const SELECT_CONTRATO = {
  ...SELECT_PARA_ESTADO_CUENTA,
  id: true,
  unidad: { select: { servicios: { select: SELECT_SERVICIO } } },
} as const satisfies Prisma.ContratoSelect;

/** ¿Está todo al día? El arriendo y cada servicio de un mes, igual para las dos partes (BK1 F9). */
@Injectable()
export class AlDiaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly facturas: FacturaServicioService,
  ) {}

  /** Con `tx` lee todo por esa conexión y las facturas salen sin enlaces: no se firma con una transacción abierta. */
  async delMes(
    quien: Quien,
    contratoId: string,
    textoMes?: string,
    tx?: ClienteDeTransaccion,
  ): Promise<AlDiaDto> {
    const db = tx ?? this.prisma;
    const contrato = await this.contrato(db, quien, contratoId);
    const mes = mesDelContrato(contrato, textoMes);
    const periodo =
      periodosDelContrato(contrato).find(
        (p) => p.periodo.getTime() === mes.getTime(),
      ) ?? null;
    const pagos = await db.pago.findMany({
      where: { contrato_id: contratoId, periodo: mes, concepto: 'CANON' },
      orderBy: { creado_en: 'asc' },
      select: {
        estado: true,
        monto_centavos: true,
        registrado_por: true,
        comprobante_ruta: true,
        desacuerdos: { where: { resuelto_en: null }, select: { id: true } },
      },
    });
    return {
      contrato_id: contratoId,
      mes: textoDelMes(mes),
      arriendo: arriendoAlDia(
        periodo,
        pagos.map(({ desacuerdos, ...pago }) => ({
          ...pago,
          en_desacuerdo: desacuerdos.length > 0,
        })),
        abonadoPorAcuerdos(contrato.acuerdos_pago, {
          concepto: 'CANON',
          periodo: mes,
        }),
      ),
      servicios: await this.servicios(contrato, mes, tx),
    };
  }

  private async servicios(
    contrato: Prisma.ContratoGetPayload<{ select: typeof SELECT_CONTRATO }>,
    mes: Date,
    tx?: ClienteDeTransaccion,
  ): Promise<ServicioAlDiaDto[]> {
    const db = tx ?? this.prisma;
    const facturas = await db.facturaServicio.findMany({
      where: { contrato_id: contrato.id, mes, anulada_en: null },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: SELECT_FACTURA,
    });
    const partes = await this.partes(db, contrato.id, mes);
    const tablero: ServicioAlDiaDto[] = [];
    for (const servicio of SERVICIOS) {
      const regla = filaEnMes(contrato.unidad.servicios, servicio, mes);
      if (!regla) continue;
      if (regla.modo === ModoServicio.SE_REPARTE) {
        tablero.push(
          await this.repartido(
            servicio,
            partes.filter((p) => p.factura.servicio === servicio),
            tx,
          ),
        );
        continue;
      }
      const suyas = facturas.filter((f) => f.servicio === servicio);
      tablero.push({
        servicio,
        modo: regla.modo,
        estado:
          regla.modo === ModoServicio.QUIEN_VIVE_AHI
            ? menosResuelto(suyas.map(estadoDeFactura))
            : 'NO_LE_TOCA',
        valor_centavos:
          suyas.length > 0
            ? suyas.reduce((suma, f) => suma + f.valor_centavos, 0)
            : null,
        dicho_por:
          suyas.filter((f) => f.pago_anotado_por).at(-1)?.pago_anotado_por ??
          null,
        con_comprobante: suyas.some((f) => f.comprobante_ruta !== null),
        facturas: await this.vistas(suyas, tx),
      });
    }
    return tablero;
  }

  /** Su parte en la última versión de cada recibo compartido de ese mes. */
  private async partes(
    db: Prisma.TransactionClient,
    contratoId: string,
    mes: Date,
  ) {
    const facturas = await db.facturaServicio.findMany({
      where: {
        contrato_id: null,
        mes,
        anulada_en: null,
        repartos: { some: { partes: { some: { contrato_id: contratoId } } } },
      },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: {
        ...SELECT_FACTURA,
        repartos: {
          orderBy: { version: 'desc' },
          take: 1,
          select: {
            partes: {
              where: { contrato_id: contratoId },
              select: { valor_centavos: true, estado: true, dicha_en: true },
            },
          },
        },
      },
    });
    return facturas.flatMap(({ repartos, ...factura }) =>
      repartos.flatMap(({ partes }) =>
        partes.map((parte) => ({ ...parte, factura })),
      ),
    );
  }

  private async repartido(
    servicio: TipoServicio,
    partes: Awaited<ReturnType<AlDiaService['partes']>>,
    tx?: ClienteDeTransaccion,
  ): Promise<ServicioAlDiaDto> {
    const dadas = partes.filter(
      (p) => p.valor_centavos > 0 && p.estado !== 'POR_DAR',
    );
    return {
      servicio,
      modo: ModoServicio.SE_REPARTE,
      estado: menosResuelto(partes.map((p) => estadoDeParteAlDia(p.estado))),
      valor_centavos:
        partes.length > 0
          ? partes.reduce((suma, p) => suma + p.valor_centavos, 0)
          : null,
      dicho_por:
        dadas.length === 0
          ? null
          : dadas.at(-1)?.dicha_en
            ? RolSolicitante.INQUILINO
            : dadas.at(-1)?.estado === 'RECIBIDA'
              ? RolSolicitante.ARRENDADOR
              : null,
      con_comprobante: false,
      facturas: await this.vistas(
        partes.map(({ factura }) => factura),
        tx,
      ),
    };
  }

  private async vistas(facturas: FacturaLeida[], tx?: ClienteDeTransaccion) {
    return tx
      ? facturas.map((factura) => this.facturas.vistaSinEnlaces(factura))
      : Promise.all(facturas.map((factura) => this.facturas.vista(factura)));
  }

  private async contrato(
    db: Prisma.TransactionClient,
    { rol, id }: Quien,
    contratoId: string,
  ) {
    if (rol === RolSolicitante.INQUILINO) {
      return contratoVinculadoDelInquilino(db, id, contratoId, SELECT_CONTRATO);
    }
    const contrato = await db.contrato.findFirst({
      where: { id: contratoId, arrendador_id: id },
      select: SELECT_CONTRATO,
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado.');
    return contrato;
  }
}
