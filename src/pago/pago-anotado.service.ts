import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ConceptoPago,
  EstadoPago,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import {
  alertarAlInquilinoDelContrato,
  vinculosDelPago,
} from '../alerta/crear-alerta';
import { soloElDueno } from '../ayudante/acceso-vivo';
import { revisarAcuerdoDeCuota } from '../acuerdo/revisar-acuerdo';
import { textoPagoAnotado } from '../alerta/textos-alerta';
import { calcularHuellaPago } from '../common/huella-idempotencia.util';
import {
  periodosDelContrato,
  recalcularEstadoPagoContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { pagoEnHecho } from '../hecho/hecho.tipos';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import {
  IdempotenciaService,
  ParametrosClave,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReciboService } from '../recibo/recibo.service';
import { AnotarPagoDto } from './dto/anotar-pago.dto';
import { PagoService } from './pago.service';
import { SELECT_OTROS_COBROS } from '../common/otros-cobros.util';
import { periodoParaPago } from './resolver-periodo-pago';

const YA_HAY: Record<ConceptoPago, string> = {
  CANON: 'Ya hay un pago reportado de ese mes',
  SALDO_ANTERIOR: 'Ya hay un abono al saldo de antes',
  ARREGLO: 'Ya hay un pago reportado de ese cobro',
  CUOTA_ACUERDO: 'Ya hay un pago reportado de esa cuota',
};

/**
 * Pagos que anota el arrendador (BK1 F2, B-97): cualquier medio, tenga o no el inquilino la app. Nacen aprobados, con
 * recibo, y el inquilino puede decir si están bien.
 */
@Injectable()
export class PagoAnotadoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotencia: IdempotenciaService,
    private readonly recibos: ReciboService,
    private readonly pagos: PagoService,
  ) {}

  async anotar(
    contratoId: string,
    arrendadorId: string,
    dto: AnotarPagoDto,
    clave?: string,
  ) {
    const parametros: ParametrosClave | undefined = clave
      ? {
          arrendadorId,
          endpoint: 'POST /contratos/:id/pagos',
          clave,
          huella: calcularHuellaPago({
            contratoId,
            monto_centavos: dto.monto_centavos,
            fecha_reportada: dto.fecha,
            periodo: dto.periodo,
            comprobante: null,
            medio: dto.medio,
            entregado_por: dto.entregado_por,
            recibido_por: dto.recibido_por,
            concepto: dto.concepto,
            cobro_arreglo_id: dto.cobro_arreglo_id,
            cuota_id: dto.cuota_id,
          }),
        }
      : undefined;
    soloElDueno(dto.concepto === ConceptoPago.CUOTA_ACUERDO);
    const reproducir = async (id: string) => ({
      pago: await this.pagos.encontrarUno(id, arrendadorId),
      reproducido: true,
    });
    if (parametros) {
      const existente =
        await this.idempotencia.buscarRecursoExistente(parametros);
      if (existente) {
        return reproducir(existente);
      }
    }

    // El mes se elige antes de bloquear: dos toques a la vez no anotan dos meses seguidos.
    const elegido = await this.validar(
      this.prisma,
      contratoId,
      arrendadorId,
      dto,
    );

    let reclamoId: string | undefined;
    if (parametros) {
      const reclamo = await this.idempotencia.reclamar(parametros);
      if ('recursoId' in reclamo) {
        return reproducir(reclamo.recursoId);
      }
      reclamoId = reclamo.reclamoId;
    }
    let pagoId: string;
    try {
      pagoId = await this.crear(
        contratoId,
        arrendadorId,
        dto,
        elegido,
        reclamoId,
      );
    } catch (error) {
      if (reclamoId) {
        await this.idempotencia.liberarReclamo(reclamoId);
      }
      throw error;
    }
    // Como al aprobar: el pago ya quedó firme y el recibo, si falla, se crea al pedirlo.
    await this.recibos.generarSinPropagarErrores(pagoId);
    return {
      pago: await this.pagos.encontrarUno(pagoId, arrendadorId),
      reproducido: false,
    };
  }

  /** Las mismas reglas de `POST /pagos` y, además, que no haya un reporte por revisar ni un posible repetido. */
  private async validar(
    cliente: Prisma.TransactionClient,
    contratoId: string,
    arrendadorId: string,
    dto: AnotarPagoDto,
    elegido?: Date,
  ): Promise<Date> {
    const contrato = await cliente.contrato.findFirst({
      where: { id: contratoId, arrendador_id: arrendadorId },
      select: { ...SELECT_PARA_ESTADO_CUENTA, ...SELECT_OTROS_COBROS },
    });
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    const periodo = periodoParaPago(
      contrato,
      periodosDelContrato(contrato),
      {
        fecha: dto.fecha,
        periodo: dto.periodo,
        concepto: dto.concepto,
        cobro_arreglo_id: dto.cobro_arreglo_id,
        cuota_id: dto.cuota_id,
        monto_centavos: dto.monto_centavos,
      },
      RolSolicitante.ARRENDADOR,
      elegido,
    );

    const concepto = dto.concepto ?? ConceptoPago.CANON;
    const deLoMismo = {
      contrato_id: contratoId,
      concepto,
      cobro_arreglo_id: dto.cobro_arreglo_id ?? null,
      cuota_id: dto.cuota_id ?? null,
    };
    const porRevisar = await cliente.pago.findFirst({
      where: { ...deLoMismo, periodo, estado: EstadoPago.PENDIENTE },
      select: { id: true },
    });
    if (porRevisar) {
      throw new ConflictException({
        codigo: 'PAGO_POR_REVISAR',
        mensaje: `${YA_HAY[concepto]} sin revisar. Resuélvelo primero.`,
        detalles: { pago_id: porRevisar.id },
      });
    }
    if (!dto.confirmar_duplicado) {
      const repetido = await cliente.pago.findFirst({
        where: {
          ...deLoMismo,
          estado: EstadoPago.APROBADO,
          monto_centavos: dto.monto_centavos,
          // Sin decir el mes, un segundo toque caería en el mes siguiente: el mismo valor y el mismo día también avisa.
          OR: [
            { periodo },
            ...(dto.periodo ? [] : [{ fecha_reportada: dto.fecha }]),
          ],
        },
        select: { id: true },
      });
      if (repetido) {
        throw new ConflictException({
          codigo: 'POSIBLE_PAGO_DUPLICADO',
          mensaje:
            'Ya hay un pago aprobado por el mismo valor. Si es otro pago, confírmalo.',
          detalles: { pago_id: repetido.id },
        });
      }
    }
    return periodo;
  }

  private crear(
    contratoId: string,
    arrendadorId: string,
    dto: AnotarPagoDto,
    elegido: Date,
    reclamoId?: string,
  ): Promise<string> {
    return this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, contratoId);
        const periodo = await this.validar(
          tx,
          contratoId,
          arrendadorId,
          dto,
          elegido,
        );
        const pago = await tx.pago.create({
          data: {
            arrendador_id: arrendadorId,
            contrato_id: contratoId,
            monto_centavos: dto.monto_centavos,
            fecha_reportada: dto.fecha,
            periodo,
            concepto: dto.concepto,
            cobro_arreglo_id: dto.cobro_arreglo_id,
            cuota_id: dto.cuota_id,
            estado: EstadoPago.APROBADO,
            resuelto_en: new Date(),
            medio: dto.medio,
            registrado_por: RolSolicitante.ARRENDADOR,
            entregado_por: dto.entregado_por,
            recibido_por: dto.recibido_por,
          },
        });
        await registrarHecho(tx, {
          tipo: 'PAGO_ANOTADO',
          contrato_id: contratoId,
          pago_id: pago.id,
          quien: elArrendador(arrendadorId),
          antes: null,
          despues: pagoEnHecho(pago),
        });
        if (reclamoId) {
          await this.idempotencia.asociarRecurso(tx, reclamoId, pago.id);
        }
        await revisarAcuerdoDeCuota(tx, pago.cuota_id);
        await recalcularEstadoPagoContrato(tx, contratoId);
        await alertarAlInquilinoDelContrato(tx, contratoId, {
          tipo: TipoAlerta.PAGO_ANOTADO,
          mensaje: textoPagoAnotado(pago),
          ...vinculosDelPago(pago),
        });
        return pago.id;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
