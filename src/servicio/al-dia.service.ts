import { Injectable, NotFoundException } from '@nestjs/common';
import { ModoServicio, Prisma, RolSolicitante } from '@prisma/client';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import { PrismaService } from '../prisma/prisma.service';
import {
  arriendoAlDia,
  filaEnMes,
  menosResuelto,
  estadoDeFactura,
  SERVICIOS,
  textoDelMes,
} from './al-dia.util';
import { AlDiaDto, ServicioAlDiaDto } from './dto/servicio.dto';
import {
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

  async delMes(
    quien: Quien,
    contratoId: string,
    textoMes?: string,
  ): Promise<AlDiaDto> {
    const contrato = await this.contrato(quien, contratoId);
    const mes = mesDelContrato(contrato, textoMes);
    const periodo =
      periodosDelContrato(contrato).find(
        (p) => p.periodo.getTime() === mes.getTime(),
      ) ?? null;
    const pagos = await this.prisma.pago.findMany({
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
      ),
      servicios: await this.servicios(contrato, mes),
    };
  }

  private async servicios(
    contrato: Prisma.ContratoGetPayload<{ select: typeof SELECT_CONTRATO }>,
    mes: Date,
  ): Promise<ServicioAlDiaDto[]> {
    const facturas = await this.prisma.facturaServicio.findMany({
      where: { contrato_id: contrato.id, mes, anulada_en: null },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: SELECT_FACTURA,
    });
    const tablero: ServicioAlDiaDto[] = [];
    for (const servicio of SERVICIOS) {
      const regla = filaEnMes(contrato.unidad.servicios, servicio, mes);
      if (!regla) continue;
      const suyas = facturas.filter((f) => f.servicio === servicio);
      const leToca =
        regla.modo === ModoServicio.QUIEN_VIVE_AHI ||
        regla.modo === ModoServicio.SE_REPARTE;
      tablero.push({
        servicio,
        modo: regla.modo,
        estado: leToca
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
        facturas: await Promise.all(
          suyas.map((factura) => this.facturas.vista(factura)),
        ),
      });
    }
    return tablero;
  }

  private async contrato({ rol, id }: Quien, contratoId: string) {
    if (rol === RolSolicitante.INQUILINO) {
      return contratoVinculadoDelInquilino(
        this.prisma,
        id,
        contratoId,
        SELECT_CONTRATO,
      );
    }
    const contrato = await this.prisma.contrato.findFirst({
      where: { id: contratoId, arrendador_id: id },
      select: SELECT_CONTRATO,
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado.');
    return contrato;
  }
}
